/**
 * Live subscription.
 *
 * Subscribes to `onLogs(programId)` and processes every transaction whose
 * logs mention the program. Because the program is single-mint and the
 * subscription is program-scoped, every event we see belongs to the
 * canonical game, so no filtering is needed.
 *
 * Notes on correctness:
 *   - `onLogs` delivers logs as soon as the tx is confirmed, but we still
 *     fetch the full transaction: the callback carries no blockTime, and
 *     its shape varies across RPC providers.
 *   - Duplicate deliveries are safe: `writer.applyEvent` is idempotent.
 *   - Missed deliveries are covered by the reconcile sweep.
 *   - Live never moves the cursor (see cursor.ts).
 *   - On process exit, we unsubscribe cleanly so Helius doesn't keep the
 *     connection pinned.
 *
 * Telegram hook:
 *   - After a successful DB commit, the live loop hands the events off to
 *     the shared Announcer (see announcer.ts) with source="live". The
 *     Announcer keeps the dedupe Set and the reconcile path goes through
 *     the same object, so at most one Telegram message is posted per
 *     transaction regardless of which path observed it first.
 */

import type { Connection, PublicKey } from "@solana/web3.js";
import { inTx, type Pool } from "./db.js";
import { fetchAndDecode } from "./fetch.js";
import { applyEvent } from "./writer.js";
import type { Announcer } from "./announcer.js";

export interface LiveHandle {
  unsubscribe: () => Promise<void>;
}

export async function startLive(
  conn: Connection,
  pool: Pool,
  programId: PublicKey,
  announcer: Announcer,
  log: (msg: string) => void,
): Promise<LiveHandle> {
  const subId = conn.onLogs(
    programId,
    async (logs, ctx) => {
      if (logs.err) return; // failed tx, nothing to index
      try {
        // Hand-roll a ConfirmedSignatureInfo-like shape for fetchAndDecode.
        const info = {
          signature: logs.signature,
          slot: ctx.slot,
          err: null,
          memo: null,
          blockTime: null,
          confirmationStatus: "confirmed" as const,
        };
        const fetched = await fetchAndDecode(conn, info);
        if (!fetched || fetched.events.length === 0) return;

        await inTx(pool, async (c) => {
          for (const event of fetched.events) {
            await applyEvent(c, event, fetched.meta);
          }
        });

        log(
          `live: ${fetched.meta.signature.slice(0, 12)}… → ${fetched.events.length} event(s)`,
        );

        // Fire Telegram notifications AFTER the DB commit so we never
        // announce something we failed to persist. The Announcer dedupes
        // against reconcile so at most one message per tx is posted.
        await announcer.announce(
          fetched.events,
          fetched.meta.signature,
          fetched.meta.blockTime,
          "live",
        );
      } catch (err) {
        // Never let a single bad tx kill the subscription.
        log(
          `live: error processing ${logs.signature.slice(0, 12)}…: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    },
    "confirmed",
  );

  log(`live: subscribed to onLogs(${programId.toBase58().slice(0, 8)}…) id=${subId}`);

  return {
    unsubscribe: async () => {
      try {
        await conn.removeOnLogsListener(subId);
      } catch {
        // Ignore: the connection may already be closed during shutdown.
      }
    },
  };
}
