/**
 * Reconcile sweep.
 *
 * Every ~30s, re-fetch recent program signatures from the RPC and make
 * sure every one of them is reflected in the DB. This catches:
 *   - Events the WebSocket dropped (transient network hiccup, provider
 *     falling behind, etc.)
 *   - Out-of-order deliveries where `live.ts` processed a later slot
 *     before an earlier one
 *   - Anything that slipped through during a brief indexer restart
 *
 * The writer is idempotent, so re-processing is cheap: rows already
 * present hit ON CONFLICT DO NOTHING and exit early.
 *
 * Telegram path:
 *   Reconcile also feeds the Announcer (source="reconcile") so the
 *   channel still gets RoundStarted/RoundWon/first-entry announcements
 *   when live's WebSocket was down during the tx. The Announcer dedupes
 *   against the live path and only announces reconcile events that are
 *   recent enough to matter (bounded age window) so restarts do not
 *   flood the channel with historical activity.
 *
 * We intentionally do NOT advance the cursor from here — that would risk
 * rolling the cursor forward past a gap we haven't actually filled. The
 * cursor is only moved by backfill or live.
 */

import type { Connection, PublicKey } from "@solana/web3.js";
import type { PgClient } from "./db.js";
import { inTx } from "./db.js";
import type { Cluster } from "./config.js";
import { load as loadCursor } from "./cursor.js";
import { fetchAndDecode } from "./fetch.js";
import { applyEvent } from "./writer.js";
import type { Announcer } from "./announcer.js";

const SWEEP_LIMIT = 100; // last 100 signatures — covers ~minutes of activity

export async function runReconcileOnce(
  conn: Connection,
  client: PgClient,
  cluster: Cluster,
  programId: PublicKey,
  announcer: Announcer,
  log: (msg: string) => void,
): Promise<{ scanned: number; applied: number; skipped: number }> {
  const sigs = await conn.getSignaturesForAddress(programId, {
    limit: SWEEP_LIMIT,
  });

  // Process oldest-first so the FK ordering holds if we ever pick up a
  // round's opening event through reconcile.
  const chronological = [...sigs].reverse();

  // Load the cursor to skip anything older than the last fully-processed
  // signature. Reconcile's job is to catch live-path gaps, which by
  // definition are at or after the cursor; pre-cursor signatures are
  // either already indexed (by backfill) or intentionally excluded (e.g.
  // pre-migration history from an abandoned game state sharing the same
  // program id). Either way, re-importing them is wrong.
  const cursor = await loadCursor(client, cluster);
  const cursorSlot = cursor.lastSlot ?? 0n;

  let scanned = 0;
  let applied = 0;
  let skipped = 0;

  for (const info of chronological) {
    scanned++;
    if (info.slot !== undefined && BigInt(info.slot) < cursorSlot) {
      skipped++;
      continue;
    }
    const fetched = await fetchAndDecode(conn, info);
    if (!fetched || fetched.events.length === 0) continue;

    await inTx(client, async (c) => {
      for (const event of fetched.events) {
        await applyEvent(c, event, fetched.meta);
        applied++;
      }
    });

    // Announcer dedupes against live and enforces the recency bound;
    // safe to call for every decoded batch unconditionally.
    await announcer.announce(
      fetched.events,
      fetched.meta.signature,
      fetched.meta.blockTime,
      "reconcile",
    );
  }

  if (applied > 0 || skipped > 0) {
    log(`reconcile: scanned=${scanned}, reapplied=${applied}, skipped_pre_cursor=${skipped}`);
  }
  return { scanned, applied, skipped };
}
