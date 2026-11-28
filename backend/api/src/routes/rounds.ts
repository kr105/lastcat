/**
 * /api/rounds: settled round history + per-round detail + entries.
 *
 * Active rounds are NOT exposed here. The frontend reads the current
 * round directly from Solana (gameStore + feedStore); this endpoint is
 * purely for historical data served from the indexer's output.
 */

import { Hono } from "hono";
import { getSql } from "../db.js";
import {
  toPastRound,
  toFeedEntry,
  type PastRoundRow,
  type EntryRow,
} from "../shape.js";

interface Env {
  Bindings: { DATABASE_URL: string };
}

const rounds = new Hono<Env>();

// ── GET /api/rounds ────────────────────────────────────────────────────────

rounds.get("/", async (c) => {
  const sql = getSql(c.env.DATABASE_URL);

  const limitRaw = c.req.query("limit");
  const cursorRaw = c.req.query("cursor");

  const limit = Math.min(
    Math.max(Number.parseInt(limitRaw ?? "10", 10) || 10, 1),
    50,
  );

  // Cursor pagination: "give me rounds older than <round>". Simpler and
  // more stable than offset-based paging when new rounds land mid-scroll.
  let rows: PastRoundRow[];
  if (cursorRaw) {
    const cursor = Number.parseInt(cursorRaw, 10);
    if (!Number.isFinite(cursor)) {
      return c.json({ error: "invalid cursor" }, 400);
    }
    rows = (await sql`
      SELECT round, status, winner, winner_payout, seed_amount,
             final_pot, burned, total_entries, unique_players,
             started_at, ended_at, duration_sec,
             started_tx_signature, winning_entry_tx_signature, claim_tx_signature
        FROM rounds
        WHERE status = 'settled'
          AND round < ${cursor}
        ORDER BY round DESC
        LIMIT ${limit}
    `) as unknown as PastRoundRow[];
  } else {
    rows = (await sql`
      SELECT round, status, winner, winner_payout, seed_amount,
             final_pot, burned, total_entries, unique_players,
             started_at, ended_at, duration_sec,
             started_tx_signature, winning_entry_tx_signature, claim_tx_signature
        FROM rounds
        WHERE status = 'settled'
        ORDER BY round DESC
        LIMIT ${limit}
    `) as unknown as PastRoundRow[];
  }

  c.header("Cache-Control", "public, max-age=30, stale-while-revalidate=300");
  return c.json(rows.map(toPastRound));
});

// ── GET /api/rounds/:round ─────────────────────────────────────────────────

rounds.get("/:round", async (c) => {
  const roundParam = c.req.param("round");
  const round = Number.parseInt(roundParam, 10);
  if (!Number.isFinite(round) || round < 0) {
    return c.json({ error: "invalid round" }, 400);
  }

  const sql = getSql(c.env.DATABASE_URL);
  const rows = (await sql`
    SELECT round, status, winner, winner_payout, seed_amount,
           final_pot, burned, total_entries, unique_players,
           started_at, ended_at, duration_sec,
           started_tx_signature, winning_entry_tx_signature, claim_tx_signature
      FROM rounds
      WHERE round = ${round}
        AND status = 'settled'
      LIMIT 1
  `) as unknown as PastRoundRow[];

  const row = rows[0];
  if (!row) return c.json({ error: "not found" }, 404);

  // Settled rounds are immutable; cache aggressively at the edge.
  c.header("Cache-Control", "public, max-age=3600, s-maxage=86400");
  return c.json(toPastRound(row));
});

// ── GET /api/rounds/:round/entries ─────────────────────────────────────────

rounds.get("/:round/entries", async (c) => {
  const roundParam = c.req.param("round");
  const round = Number.parseInt(roundParam, 10);
  if (!Number.isFinite(round) || round < 0) {
    return c.json({ error: "invalid round" }, 400);
  }

  const limit = Math.min(
    Math.max(Number.parseInt(c.req.query("limit") ?? "50", 10) || 50, 1),
    200,
  );
  const beforeRaw = c.req.query("before");
  let beforeCursor: number | null = null;
  if (beforeRaw) {
    const parsedBefore = Number.parseInt(beforeRaw, 10);
    if (!Number.isFinite(parsedBefore) || parsedBefore < 1) {
      return c.json({ error: "invalid before cursor" }, 400);
    }
    beforeCursor = parsedBefore;
  }

  const sql = getSql(c.env.DATABASE_URL);
  const rows =
    beforeCursor !== null
      ? ((await sql`
          SELECT tx_signature, round, player, entry_index, pot_amount, timer_reset, block_time
            FROM entries
            WHERE round = ${round}
              AND entry_index < ${beforeCursor}
            ORDER BY entry_index DESC
            LIMIT ${limit}
        `) as unknown as EntryRow[])
      : ((await sql`
          SELECT tx_signature, round, player, entry_index, pot_amount, timer_reset, block_time
            FROM entries
            WHERE round = ${round}
            ORDER BY entry_index DESC
            LIMIT ${limit}
        `) as unknown as EntryRow[]);

  c.header("Cache-Control", "public, max-age=30, stale-while-revalidate=300");
  return c.json(rows.reverse().map(toFeedEntry));
});

export default rounds;
