/**
 * /api/health — indexer + DB liveness.
 *
 * Surfaces the indexer cursor's age for the current cluster so we (or a
 * monitoring cron) can alert when the indexer falls behind. This is the
 * endpoint the spec says should trigger an alert if `indexerLagSec > 60`.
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
  updated_at: string;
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
      Math.floor((Date.now() - new Date(row.updated_at).getTime()) / 1000),
    );

    return c.json({
      ok: lagSec < 60,
      cluster,
      apiVersion: c.env.API_VERSION,
      indexerLagSec: lagSec,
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
        error: err instanceof Error ? err.message : String(err),
      },
      503,
    );
  }
});

export default health;
