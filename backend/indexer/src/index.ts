/**
 * Indexer entrypoint.
 *
 * Startup sequence:
 *   1. Load .env (local dev only — Railway injects env vars directly)
 *   2. Load config (fail fast on missing env)
 *   3. Connect to Postgres (direct connection — not pooled)
 *   4. Run backfill up to the current tip
 *   5. Start live subscription
 *   6. Start reconcile sweep + stats refresh timers
 *   7. Start the settlement cranker (if ENABLE_SETTLEMENT_BOT=true)
 *   8. Handle SIGINT/SIGTERM gracefully
 *
 * The settlement cranker runs as a background loop inside this same
 * process — see cranker.ts for the rationale.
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
    // Devnet RPC is flaky — wrap fetch with retry + public-devnet
    // fallback so transient 5xx bursts don't drop backfill/reconcile
    // calls. WS is a separate transport; Solana's client handles its
    // own reconnect there.
    fetch: makeResilientFetch(cfg.rpcUrl) as typeof fetch,
  });

  const client = await connect(cfg.databaseUrl);
  log("postgres: connected");

  // 1. Backfill
  await runBackfill(conn, client, cfg.cluster, cfg.programId, log);

  // 2. Live subscription
  const live = await startLive(conn, client, cfg.cluster, cfg.programId, log);

  // 3. Reconcile sweep
  const reconcileTimer = setInterval(() => {
    runReconcileOnce(conn, client, cfg.programId, log).catch((err) => {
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
      // Don't crash the indexer if the cranker fails to start — the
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

  // 6. Shutdown
  const shutdown = async (signal: string) => {
    log(`${signal} received — shutting down`);
    clearInterval(reconcileTimer);
    clearInterval(statsTimer);
    cranker?.stop();
    await live.unsubscribe();
    await client.end().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  log("indexer online — ctrl-c to stop");
}

main().catch((err) => {
  console.error("fatal:", err);
  process.exit(1);
});
