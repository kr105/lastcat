/**
 * Persistent indexer cursor.
 *
 * One row per cluster. `last_signature` / `last_slot` hold the newest
 * signature the ordered backfill path has fully processed, which is the
 * restart point. Live WebSocket processing deliberately does not move
 * this high-water mark: logs can arrive out of order, and advancing a
 * restart cursor from live traffic can permanently hide an older missed
 * transaction.
 *
 * Backfill saves the cursor in the same transaction as the events it
 * wrote, so a crashed indexer restarts from committed state without
 * duplicating or missing events.
 *
 * `updated_at` doubles as the process heartbeat that /api/health reads
 * (see `touch`).
 */

import type { Queryable } from "./db.js";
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
 * Load the cursor for the given cluster, or return an empty cursor when
 * no row exists or no signature has been saved yet. Never inserts.
 */
export async function load(db: Queryable, cluster: Cluster): Promise<Cursor> {
  const res = await db.query<CursorRow>(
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
 * Persist the cursor. Upserts on (cluster). Callers pass the newest
 * signature+slot they have successfully processed; from then on the
 * indexer treats everything up to and including it as durably indexed.
 */
export async function save(
  db: Queryable,
  cluster: Cluster,
  lastSignature: string,
  lastSlot: bigint,
): Promise<void> {
  await db.query(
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
 * Heartbeat: bump `updated_at` without moving the restart point. The
 * indexer calls this on a fixed timer while the process is up, so
 * /api/health can tell a quiet game from a dead indexer.
 */
export async function touch(db: Queryable, cluster: Cluster): Promise<void> {
  await db.query(
    `INSERT INTO indexer_cursor (cluster, updated_at)
       VALUES ($1, now())
       ON CONFLICT (cluster) DO UPDATE
         SET updated_at = EXCLUDED.updated_at`,
    [cluster],
  );
}
