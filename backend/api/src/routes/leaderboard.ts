/**
 * /api/leaderboard — Hall of Cats ranking.
 *
 * `by=wins`  → ordered by rounds_won DESC (then by total_won_cat as tiebreak)
 * `by=cat`   → ordered by total_won_cat DESC (then by rounds_won as tiebreak)
 *
 * Both sorts are backed by dedicated indexes on player_stats.
 */

import { Hono } from "hono";
import { getSql } from "../db.js";

interface Env {
  Bindings: { DATABASE_URL: string };
}

interface LeaderboardRow {
  player: string;
  total_entries: number;
  rounds_played: number;
  rounds_won: number;
  total_won_cat: string;
  last_seen: string | null;
}

const leaderboard = new Hono<Env>();

leaderboard.get("/", async (c) => {
  const by = c.req.query("by") === "cat" ? "cat" : "wins";
  const limit = Math.min(
    Math.max(Number.parseInt(c.req.query("limit") ?? "20", 10) || 20, 1),
    100,
  );

  const sql = getSql(c.env.DATABASE_URL);

  // Two separate queries: parametrizing ORDER BY is awkward with tagged
  // templates and we only support two fixed orderings anyway.
  const rows =
    by === "cat"
      ? ((await sql`
          SELECT player, total_entries, rounds_played, rounds_won,
                 total_won_cat, last_seen
            FROM player_stats
            ORDER BY total_won_cat DESC, rounds_won DESC
            LIMIT ${limit}
        `) as unknown as LeaderboardRow[])
      : ((await sql`
          SELECT player, total_entries, rounds_played, rounds_won,
                 total_won_cat, last_seen
            FROM player_stats
            ORDER BY rounds_won DESC, total_won_cat DESC
            LIMIT ${limit}
        `) as unknown as LeaderboardRow[]);

  c.header("Cache-Control", "public, max-age=30, stale-while-revalidate=300");
  return c.json(
    rows.map((r) => ({
      player: r.player,
      totalEntries: r.total_entries,
      roundsPlayed: r.rounds_played,
      roundsWon: r.rounds_won,
      totalWonCat: r.total_won_cat,
      lastSeen: r.last_seen
        ? Math.floor(new Date(r.last_seen).getTime() / 1000)
        : 0,
    })),
  );
});

export default leaderboard;
