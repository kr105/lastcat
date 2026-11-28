/**
 * Persistent indexer cursor.
 *
 * One row per cluster. The cursor stores the newest signature that the
 * ordered backfill path has fully processed. Live WebSocket processing
 * deliberately does not move this high-water mark: logs can arrive out of
 * order, and advancing a restart cursor from live traffic can permanently
 * hide an older missed transaction.
 *
 * Because writes happen inside a transaction alongside the event inserts,
 * the cursor always reflects committed DB state, so a crashed indexer can
 * restart without duplicating or missing events.
 */

import type { PgClient } from "./db.js";
import type { Cluster } from "./config.js";

export interface Cursor {
  cluster: Cluster;
  lastSignature: string | null;
  lastSlot: bigint | null;
  updatedAt: Date;
}

interface CursorRow {
  cluster: Cluster;
  last_signature: string | null;
  last_slot: string | null; // pg returns bigint as string by default
  updated_at: Date;
}

/**
 * Load the cursor for the given cluster, or return a fresh empty cursor
 * if this is the first run. Does NOT insert an empty row; the first
 * insert happens implicitly on `save()`.
 */
export async function load(client: PgClient, cluster: Cluster): Promise<Cursor> {
  const res = await client.query<CursorRow>(
    `SELECT cluster, last_signature, last_slot, updated_at
       FROM indexer_cursor
       WHERE cluster = $1`,
    [cluster],
  );
  const row = res.rows[0];
  if (!row) {
    return {
      cluster,
      lastSignature: null,
      lastSlot: null,
      updatedAt: new Date(0),
    };
  }
  return {
    cluster: row.cluster,
    lastSignature: row.last_signature,
    lastSlot: row.last_slot !== null ? BigInt(row.last_slot) : null,
    updatedAt: row.updated_at,
  };
}

/**
 * Persist the cursor. Upserts on (cluster). Callers should pass the
 * highest signature+slot they have successfully processed. After this
 * commit, the indexer treats everything up to and including this point
 * as durably indexed.
 */
export async function save(
  client: PgClient,
  cluster: Cluster,
  lastSignature: string,
  lastSlot: bigint,
): Promise<void> {
  await client.query(
    `INSERT INTO indexer_cursor (cluster, last_signature, last_slot, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (cluster) DO UPDATE
         SET last_signature = EXCLUDED.last_signature,
             last_slot      = EXCLUDED.last_slot,
             updated_at     = EXCLUDED.updated_at`,
    [cluster, lastSignature, lastSlot.toString()],
  );
}

/**
 * Heartbeat the cursor row without moving the backfill high-water mark.
 * /api/health uses updated_at as the liveness signal, while last_signature
 * remains a conservative restart point.
 */
export async function touch(
  client: PgClient,
  cluster: Cluster,
): Promise<void> {
  await client.query(
    `INSERT INTO indexer_cursor (cluster, updated_at)
       VALUES ($1, now())
       ON CONFLICT (cluster) DO UPDATE
         SET updated_at = EXCLUDED.updated_at`,
    [cluster],
  );
}
