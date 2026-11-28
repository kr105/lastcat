/**
 * Reconcile sweep.
 *
 * On a timer (RECONCILE_INTERVAL_MS, default 30s), re-fetch the most recent
 * program signatures and apply them again. This catches:
 *   - Events the WebSocket dropped (transient network hiccup, provider
 *     falling behind, etc.)
 *   - Anything that landed while the indexer was restarting
 *
 * The writer is idempotent, so re-processing is cheap and only rows that
 * were missing get written. The sweep logs how many it filled.
 *
 * Telegram path:
 *   Reconcile also feeds the Announcer (source="reconcile") so the
 *   channel still gets RoundStarted/RoundWon/first-entry announcements
 *   when live's WebSocket was down during the tx. The Announcer dedupes
 *   against the live path and only announces reconcile events that are
 *   recent enough to matter (bounded age window) so restarts do not
 *   flood the channel with historical activity.
 *
 * We intentionally do NOT advance the cursor from here: that would risk
 * rolling the restart cursor forward past a gap we have not actually
 * filled. The cursor is only moved by the ordered backfill path.
 */

import type { Connection, PublicKey } from "@solana/web3.js";
import { inTx, type Pool } from "./db.js";
import { fetchAndDecode } from "./fetch.js";
import { applyEvent } from "./writer.js";
import type { Announcer } from "./announcer.js";

const SWEEP_LIMIT = 100; // last 100 signatures, covers ~minutes of activity

export async function runReconcileOnce(
  conn: Connection,
  pool: Pool,
  programId: PublicKey,
  announcer: Announcer,
  log: (msg: string) => void,
): Promise<void> {
  const sigs = await conn.getSignaturesForAddress(programId, {
    limit: SWEEP_LIMIT,
  });

  // Oldest first, so a round's entries are written before its RoundWon
  // (which derives unique_players and the winning entry from them).
  const chronological = [...sigs].reverse();

  let filled = 0;

  for (const info of chronological) {
    const fetched = await fetchAndDecode(conn, info);
    if (!fetched || fetched.events.length === 0) continue;

    await inTx(pool, async (c) => {
      for (const event of fetched.events) {
        if (await applyEvent(c, event, fetched.meta)) filled++;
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

  if (filled > 0) {
    log(
      `reconcile: wrote ${filled} event(s) not yet indexed (scanned ${chronological.length} signatures)`,
    );
  }
}
