/**
 * /api/stats — lifetime totals for the game.
 *
 * Used by the Hero section and any "since launch" copy in the UI.
 * Cheap aggregate over rounds + entries; cached briefly at the edge.
 */

import { Hono } from "hono";
import { getSql } from "../db.js";

interface Env {
  Bindings: { DATABASE_URL: string };
}

interface StatsRow {
  total_rounds: number;
  total_settled: number;
  total_burned: string;
  total_entries: number;
  unique_players: number;
}

const stats = new Hono<Env>();

stats.get("/", async (c) => {
  const sql = getSql(c.env.DATABASE_URL);
  const rows = (await sql`
    SELECT
      (SELECT COUNT(*)::int FROM rounds)                          AS total_rounds,
      (SELECT COUNT(*)::int FROM rounds WHERE status = 'settled') AS total_settled,
      COALESCE((SELECT SUM(burned_amount) FROM rounds WHERE status = 'settled'), 0)::text
                                                                   AS total_burned,
      (SELECT COUNT(*)::int FROM entries)                          AS total_entries,
      (SELECT COUNT(DISTINCT player)::int FROM entries)            AS unique_players
  `) as unknown as StatsRow[];

  const row = rows[0] ?? {
    total_rounds: 0,
    total_settled: 0,
    total_burned: "0",
    total_entries: 0,
    unique_players: 0,
  };

  c.header("Cache-Control", "public, max-age=30, stale-while-revalidate=300");
  return c.json({
    totalRounds: row.total_rounds,
    totalSettled: row.total_settled,
    totalBurned: row.total_burned,
    totalEntries: row.total_entries,
    uniquePlayers: row.unique_players,
  });
});

export default stats;
