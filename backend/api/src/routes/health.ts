/**
 * /api/health: indexer + DB liveness.
 *
 * `indexerLagSec` is the age of indexer_cursor.updated_at for this
 * cluster. The indexer bumps it every 15s while its process is up (and
 * on every backfilled transaction), so the value stays low between
 * rounds and only grows when the indexer is down or cannot reach the DB.
 * `ok` turns false once it reaches 60, which is the alert threshold.
 */

import { Hono } from "hono";
import { getSql } from "../db.js";

interface Env {
  Bindings: {
    DATABASE_URL: string;
    CLUSTER: string;
    API_VERSION: string;
  };
}

interface CursorRow {
  last_signature: string | null;
  last_slot: string | null;
  updated_at: Date;
}

const health = new Hono<Env>();

health.get("/", async (c) => {
  const cluster = c.env.CLUSTER ?? "devnet";

  try {
    const sql = getSql(c.env.DATABASE_URL);
    const rows = (await sql`
      SELECT last_signature, last_slot, updated_at
        FROM indexer_cursor
        WHERE cluster = ${cluster}
        LIMIT 1
    `) as unknown as CursorRow[];

    const row = rows[0];
    if (!row) {
      return c.json({
        ok: false,
        cluster,
        apiVersion: c.env.API_VERSION,
        reason: "no cursor row yet",
        dbOk: true,
      });
    }

    const lagSec = Math.max(
      0,
      Math.floor((Date.now() - row.updated_at.getTime()) / 1000),
    );

    return c.json({
      ok: lagSec < 60,
      cluster,
      apiVersion: c.env.API_VERSION,
      indexerLagSec: lagSec,
      // Slot of the newest transaction the ordered backfill committed (the
      // restart point). Live and reconcile do not move it, so after startup
      // it trails the chain tip and is not a lag measure.
      lastProcessedSlot: row.last_slot ? Number(row.last_slot) : 0,
      dbOk: true,
    });
  } catch (err) {
    return c.json(
      {
        ok: false,
        cluster,
        apiVersion: c.env.API_VERSION,
        dbOk: false,
        error: "database unavailable",
      },
      503,
    );
  }
});

export default health;
