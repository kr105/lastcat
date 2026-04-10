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
 * We intentionally do NOT advance the cursor from here — that would risk
 * rolling the cursor forward past a gap we haven't actually filled. The
 * cursor is only moved by backfill or live.
 */

import type { Connection, PublicKey } from "@solana/web3.js";
import type { PgClient } from "./db.js";
import { inTx } from "./db.js";
import { fetchAndDecode } from "./fetch.js";
import { applyEvent } from "./writer.js";

const SWEEP_LIMIT = 100; // last 100 signatures — covers ~minutes of activity

export async function runReconcileOnce(
  conn: Connection,
  client: PgClient,
  programId: PublicKey,
  log: (msg: string) => void,
): Promise<{ scanned: number; applied: number }> {
  const sigs = await conn.getSignaturesForAddress(programId, {
    limit: SWEEP_LIMIT,
  });

  // Process oldest-first so the FK ordering holds if we ever pick up a
  // round's opening event through reconcile.
  const chronological = [...sigs].reverse();

  let scanned = 0;
  let applied = 0;

  for (const info of chronological) {
    scanned++;
    const fetched = await fetchAndDecode(conn, info);
    if (!fetched || fetched.events.length === 0) continue;

    await inTx(client, async (c) => {
      for (const event of fetched.events) {
        await applyEvent(c, event, fetched.meta);
        applied++;
      }
    });
  }

  if (applied > 0) {
    log(`reconcile: scanned=${scanned}, events reapplied=${applied}`);
  }
  return { scanned, applied };
}
