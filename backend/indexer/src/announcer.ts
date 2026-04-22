/**
 * Telegram announcer with shared dedupe.
 *
 * Both the live subscription and the reconcile sweep decode the same
 * program events, and we want the Telegram channel to see one message
 * per lifecycle event regardless of which code path produced it. A
 * single shared announcer keeps that dedupe in one place.
 *
 * Why reconcile is a source at all:
 *   Helius' public WebSocket occasionally drops the onLogs subscription
 *   (rate limiting, transient disconnects). When that happens, live
 *   misses the tx entirely — the DB still catches up through the 30s
 *   reconcile sweep, but without a Telegram path from reconcile the
 *   announcement is lost forever. Routing reconcile through the
 *   announcer fills that gap.
 *
 * Dedupe strategy:
 *   - In-memory Set of announced tx signatures, bounded to 1024 entries
 *     (evicts the oldest half when full).
 *   - For reconcile-sourced announcements, we also require the event's
 *     block_time to be within the last `RECONCILE_MAX_AGE_MS` so that a
 *     fresh indexer restart does not re-announce hours of historical
 *     activity by re-scanning the last 100 signatures.
 *   - Live announcements always go through regardless of age — an
 *     onLogs delivery is by definition brand-new.
 *
 * Failure mode:
 *   All Telegram calls are best-effort. We catch per-event so one bad
 *   message does not suppress the others in the same transaction.
 */

import type { DecodedEvent } from "./events.js";
import type { TelegramNotifier } from "./telegram.js";

export type AnnounceSource = "live" | "reconcile";

export interface Announcer {
  announce: (
    events: DecodedEvent[],
    sig: string,
    blockTime: Date,
    source: AnnounceSource,
  ) => Promise<void>;
}

/**
 * Reconcile-sourced announcements only fire for events whose block_time
 * is at most this far in the past. Ten minutes is short enough that a
 * restart does not flood the channel with stale history, and long
 * enough to cover a WS outage that persists across several reconcile
 * cycles.
 */
const RECONCILE_MAX_AGE_MS = 10 * 60 * 1000;

export function createAnnouncer(
  telegram: TelegramNotifier,
  log: (msg: string) => void,
): Announcer {
  const announced = new Set<string>();

  function markAnnounced(sig: string): boolean {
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
  }

  return {
    announce: async (events, sig, blockTime, source) => {
      if (events.length === 0) return;
      if (source === "reconcile") {
        if (Date.now() - blockTime.getTime() > RECONCILE_MAX_AGE_MS) return;
      }
      if (!markAnnounced(sig)) return;

      for (const event of events) {
        try {
          if (event.kind === "RoundStarted") {
            await telegram.onRoundStarted(event);
          } else if (event.kind === "RoundWon") {
            await telegram.onRoundWon(event, sig);
          } else if (
            event.kind === "KeyPurchased" &&
            event.entryCount === 1n
          ) {
            await telegram.onFirstEntry(event);
          }
        } catch (err) {
          log(
            `announcer: telegram hook error on ${event.kind} (${source}): ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        }
      }
    },
  };
}
