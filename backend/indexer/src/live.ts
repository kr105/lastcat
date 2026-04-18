/**
 * Live subscription.
 *
 * Subscribes to `onLogs(programId)` and processes every transaction whose
 * logs mention the program. Because the program is single-mint and the
 * subscription is program-scoped, every event we see belongs to the
 * canonical game — no filtering needed.
 *
 * Notes on correctness:
 *   - `onLogs` delivers logs as soon as the tx is confirmed, but we still
 *     need to fetch the full transaction to get blockTime and slot. The
 *     decoded logs from the callback are NOT authoritative because the
 *     callback shape can vary across RPC providers.
 *   - Duplicate deliveries are safe: `writer.applyEvent` is idempotent.
 *   - Missed deliveries are covered by the 30s reconcile sweep.
 *   - On process exit, we unsubscribe cleanly so Helius doesn't keep the
 *     connection pinned.
 *
 * Telegram hook:
 *   - After a successful DB commit, the live loop fires the notifier for
 *     the three lifecycle events (RoundStarted, RoundWon, first KeyPurchased
 *     per round). "First entry" is detected by entryCount === 1. The
 *     reconcile sweep does NOT fire notifications: we only want to announce
 *     events as they happen live, not re-announce on restart.
 */

import type { Connection, PublicKey } from "@solana/web3.js";
import type { PgClient } from "./db.js";
import { inTx } from "./db.js";
import type { Cluster } from "./config.js";
import { save as saveCursor } from "./cursor.js";
import { fetchAndDecode } from "./fetch.js";
import { applyEvent } from "./writer.js";
import type { TelegramNotifier } from "./telegram.js";

export interface LiveHandle {
  unsubscribe: () => Promise<void>;
}

export async function startLive(
  conn: Connection,
  client: PgClient,
  cluster: Cluster,
  programId: PublicKey,
  telegram: TelegramNotifier,
  log: (msg: string) => void,
): Promise<LiveHandle> {
  // Short-window dedupe so the Telegram notifier does not fire twice for
  // the same tx if onLogs delivers the same signature more than once
  // (rare but seen on provider reconnects). Bounded eviction keeps the
  // set from growing forever.
  const announced = new Set<string>();
  const markAnnounced = (sig: string): boolean => {
    if (announced.has(sig)) return false;
    announced.add(sig);
    if (announced.size > 1024) {
      // Drop the oldest half. Set preserves insertion order.
      let i = 0;
      for (const s of announced) {
        announced.delete(s);
        if (++i >= 512) break;
      }
    }
    return true;
  };

  const subId = conn.onLogs(
    programId,
    async (logs, ctx) => {
      if (logs.err) return; // failed tx — nothing to index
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
        if (!fetched) return;

        await inTx(client, async (c) => {
          for (const event of fetched.events) {
            await applyEvent(c, event, fetched.meta);
          }
          await saveCursor(c, cluster, fetched.meta.signature, fetched.meta.slot);
        });

        if (fetched.events.length > 0) {
          log(
            `live: ${fetched.meta.signature.slice(0, 12)}… → ${fetched.events.length} event(s)`,
          );
        }

        // Fire Telegram notifications AFTER the DB commit so we never
        // announce something we failed to persist. Failures here are
        // logged but never re-thrown — notifications are best-effort.
        // Dedupe by tx signature so a duplicate onLogs delivery never
        // double-announces.
        if (markAnnounced(fetched.meta.signature)) {
          for (const event of fetched.events) {
            try {
              if (event.kind === "RoundStarted") {
                await telegram.onRoundStarted(event);
              } else if (event.kind === "RoundWon") {
                await telegram.onRoundWon(event, fetched.meta.signature);
              } else if (event.kind === "KeyPurchased" && event.entryCount === 1n) {
                await telegram.onFirstEntry(event);
              }
            } catch (err) {
              log(
                `live: telegram hook error on ${event.kind}: ${
                  err instanceof Error ? err.message : String(err)
                }`,
              );
            }
          }
        }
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
        // Ignore — the connection may already be closed during shutdown.
      }
    },
  };
}
