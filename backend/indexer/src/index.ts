/**
 * Indexer entrypoint.
 *
 * Startup sequence:
 *   1. Load .env (local dev only; Railway injects env vars directly) and
 *      config (fail fast on missing env)
 *   2. Open the Postgres pool and start the cursor heartbeat
 *   3. Build the Telegram notifier (no-op if disabled) and announcer
 *   4. Run backfill up to the current tip
 *   5. Start the live subscription
 *   6. Start the reconcile sweep and stats refresh timers
 *   7. Start the settlement cranker (if ENABLE_SETTLEMENT_BOT=true)
 *   8. Start the round scheduler (if ENABLE_SCHEDULER=true)
 *   9. Handle SIGINT/SIGTERM gracefully
 *
 * The settlement cranker runs as a background loop inside this same
 * process (see cranker.ts for the rationale). The scheduler runs
 * likewise: same operator hot key, same connection.
 */

import "dotenv/config";
import { Connection } from "@solana/web3.js";
import { loadConfig } from "./config.js";
import { connect } from "./db.js";
import { runBackfill } from "./backfill.js";
import { startLive } from "./live.js";
import { runReconcileOnce } from "./reconcile.js";
import { refreshPlayerStats } from "./writer.js";
import { touch as touchCursor } from "./cursor.js";
import { makeResilientFetch } from "./rpc.js";
import { startCranker, type CrankerHandle } from "./cranker.js";
import { createTelegramNotifier } from "./telegram.js";
import { createAnnouncer } from "./announcer.js";
import { startScheduler, type SchedulerHandle } from "./scheduler.js";

/** How often the cursor heartbeat runs; /api/health alerts after 60s without one. */
const HEARTBEAT_INTERVAL_MS = 15_000;

function log(msg: string): void {
  const ts = new Date().toISOString();
  console.log(`[${ts}] ${msg}`);
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  log(`starting indexer for cluster=${cfg.cluster}`);
  log(`program=${cfg.programId.toBase58()} mint=${cfg.tokenMint.toBase58()}`);

  const conn = new Connection(cfg.rpcUrl, {
    commitment: "confirmed",
    wsEndpoint: cfg.rpcWsUrl,
    // Retry transient 5xx/429 bursts so they don't drop backfill and
    // reconcile calls; devnet also falls back to the public devnet RPC
    // (see rpc.ts). WS is a separate transport; Solana's client handles
    // its own reconnect there.
    fetch: makeResilientFetch(cfg.rpcUrl, cfg.cluster),
  });

  const pool = await connect(cfg.databaseUrl, log);
  log("postgres: connected");

  // Heartbeat: keeps indexer_cursor.updated_at fresh while the process
  // is up, so /api/health can tell a quiet game from a dead indexer.
  const heartbeat = () =>
    touchCursor(pool, cfg.cluster).catch((err) => {
      log(`heartbeat error: ${err instanceof Error ? err.message : String(err)}`);
    });
  void heartbeat();
  const heartbeatTimer = setInterval(heartbeat, HEARTBEAT_INTERVAL_MS);

  // Telegram notifier. No-op if disabled or credentials missing.
  const telegram = createTelegramNotifier(
    {
      enabled: cfg.enableTelegram,
      botToken: cfg.telegramBotToken,
      chatId: cfg.telegramChatId,
      siteUrl: cfg.siteUrl,
      solscanBase: cfg.solscanBase,
    },
    log,
  );

  // Shared announcer dedupes across the live and reconcile paths so a
  // tx is announced at most once even when both observe it.
  const announcer = createAnnouncer(telegram, log);

  await runBackfill(conn, pool, cfg.cluster, cfg.programId, log);

  // Live subscription, wired to the Announcer for event-driven announcements.
  const live = await startLive(conn, pool, cfg.programId, announcer, log);

  // Reconcile sweep: fills and announces events the live path missed, e.g.
  // while the WebSocket was rate-limited or dropped. A sweep that outlasts
  // the interval makes the next tick a no-op instead of running two at once.
  let reconcileInFlight = false;
  const reconcileTimer = setInterval(() => {
    if (reconcileInFlight) return;
    reconcileInFlight = true;
    runReconcileOnce(conn, pool, cfg.programId, announcer, log)
      .catch((err) => {
        log(`reconcile error: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        reconcileInFlight = false;
      });
  }, cfg.reconcileIntervalMs);

  const statsTimer = setInterval(() => {
    refreshPlayerStats(pool).catch((err) => {
      log(`stats refresh error: ${err instanceof Error ? err.message : String(err)}`);
    });
  }, cfg.statsRefreshIntervalMs);

  // Settlement cranker (optional). Runs as a polling loop inside this
  // process so the operator hot key never leaves the indexer box.
  let cranker: CrankerHandle | null = null;
  if (cfg.enableSettlementBot) {
    try {
      cranker = await startCranker({
        conn,
        db: pool,
        cluster: cfg.cluster,
        programId: cfg.programId,
        tokenMint: cfg.tokenMint,
        operatorHotKeyPath: cfg.operatorHotKeyPath,
        operatorHotKeyB58: cfg.operatorHotKeyB58,
        graceSec: cfg.settlementGraceSec,
        pollMs: cfg.settlementPollMs,
        autoStartRound: cfg.autoStartRound,
        log,
      });
    } catch (err) {
      // Don't crash the indexer if the cranker fails to start: the
      // indexer is still valuable on its own and we'd rather surface
      // the error via logs than kill the whole service.
      log(
        `cranker: FAILED to start: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  } else {
    log("cranker: disabled (set ENABLE_SETTLEMENT_BOT=true to enable)");
  }

  // Round scheduler (optional). Fires start_round at fixed UTC
  // times, with T-30 and T-5 pre-announcements through Telegram.
  let scheduler: SchedulerHandle | null = null;
  if (cfg.enableScheduler) {
    if (!cfg.operatorHotKeyPath && !cfg.operatorHotKeyB58) {
      log(
        "scheduler: FAILED to start: no operator hot key (set OPERATOR_HOT_KEY_PATH or OPERATOR_HOT_KEY_B58)",
      );
    } else if (cfg.scheduledStartsUtc.length === 0) {
      log("scheduler: enabled but SCHEDULED_STARTS_UTC is empty, not starting");
    } else {
      try {
        scheduler = await startScheduler({
          conn,
          programId: cfg.programId,
          tokenMint: cfg.tokenMint,
          operatorHotKeyPath: cfg.operatorHotKeyPath,
          operatorHotKeyB58: cfg.operatorHotKeyB58,
          slotsUtc: cfg.scheduledStartsUtc,
          telegram,
          log,
        });
      } catch (err) {
        log(
          `scheduler: FAILED to start: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
  } else {
    log("scheduler: disabled (set ENABLE_SCHEDULER=true to enable)");
  }

  const shutdown = async (signal: string) => {
    log(`${signal} received, shutting down`);
    clearInterval(heartbeatTimer);
    clearInterval(reconcileTimer);
    clearInterval(statsTimer);
    cranker?.stop();
    scheduler?.stop();
    await live.unsubscribe();
    await pool.end().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  log("indexer online, ctrl-c to stop");
}

main().catch((err) => {
  console.error("fatal:", err);
  process.exit(1);
});
