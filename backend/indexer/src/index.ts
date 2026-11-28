/**
 * Indexer entrypoint.
 *
 * Startup sequence:
 *   1. Load .env (local dev only; Railway injects env vars directly)
 *   2. Load config (fail fast on missing env)
 *   3. Connect to Postgres (direct connection, not pooled)
 *   4. Build Telegram notifier (no-op if disabled)
 *   5. Run backfill up to the current tip
 *   6. Start live subscription (wired to the Telegram notifier)
 *   7. Start reconcile sweep + stats refresh timers
 *   8. Start the settlement cranker (if ENABLE_SETTLEMENT_BOT=true)
 *   9. Start the round scheduler (if ENABLE_SCHEDULER=true)
 *  10. Handle SIGINT/SIGTERM gracefully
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
import { makeResilientFetch } from "./rpc.js";
import { startCranker, type CrankerHandle } from "./cranker.js";
import { createTelegramNotifier } from "./telegram.js";
import { createAnnouncer } from "./announcer.js";
import { startScheduler, type SchedulerHandle } from "./scheduler.js";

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
    // Devnet RPC is flaky: wrap fetch with retry + public-devnet
    // fallback so transient 5xx bursts don't drop backfill/reconcile
    // calls. WS is a separate transport; Solana's client handles its
    // own reconnect there.
    fetch: makeResilientFetch(cfg.rpcUrl) as typeof fetch,
  });

  const client = await connect(cfg.databaseUrl);
  log("postgres: connected");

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

  // 1. Backfill
  await runBackfill(conn, client, cfg.cluster, cfg.programId, log);

  // 2. Live subscription (wired to the Announcer for event-driven announcements)
  const live = await startLive(
    conn,
    client,
    cfg.cluster,
    cfg.programId,
    announcer,
    log,
  );

  // 3. Reconcile sweep (announces any events the live path missed, e.g.
  // while the WebSocket was rate-limited or dropped).
  const reconcileTimer = setInterval(() => {
    runReconcileOnce(conn, client, cfg.cluster, cfg.programId, announcer, log).catch((err) => {
      log(`reconcile error: ${err instanceof Error ? err.message : String(err)}`);
    });
  }, cfg.reconcileIntervalMs);

  // 4. Stats refresh
  const statsTimer = setInterval(() => {
    refreshPlayerStats(client).catch((err) => {
      log(`stats refresh error: ${err instanceof Error ? err.message : String(err)}`);
    });
  }, cfg.statsRefreshIntervalMs);

  // 5. Settlement cranker (optional). Runs as a polling loop inside
  // this process so the operator hot key never leaves the indexer box.
  let cranker: CrankerHandle | null = null;
  if (cfg.enableSettlementBot) {
    try {
      cranker = await startCranker({
        conn,
        db: client,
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

  // 6. Round scheduler (optional). Fires start_round at fixed UTC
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

  // 7. Shutdown
  const shutdown = async (signal: string) => {
    log(`${signal} received, shutting down`);
    clearInterval(reconcileTimer);
    clearInterval(statsTimer);
    cranker?.stop();
    scheduler?.stop();
    await live.unsubscribe();
    await client.end().catch(() => {});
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
