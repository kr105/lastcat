/**
 * /api/players/:pubkey — per-player profile for Hall of Cats detail pages.
 *
 * Joins `player_stats` (materialized view) with the 5 most recent settled
 * rounds the player participated in. Used by future /players/[pk] routes
 * in the SvelteKit app.
 */

import { Hono } from "hono";
import { getSql } from "../db.js";
import { toPastRound, type PastRoundRow } from "../shape.js";

interface Env {
  Bindings: { DATABASE_URL: string };
}

const players = new Hono<Env>();

interface StatsRow {
  player: string;
  total_entries: number;
  rounds_played: number;
  rounds_won: number;
  total_won_cat: string;
  last_seen: string | null;
}

// Solana public keys are base58-encoded, 32-44 chars. We don't want the
// regex to be too strict — accept anything that base58-decodes to 32 bytes
// at the consumer side — but reject obvious garbage up-front.
const PUBKEY_LIKE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

players.get("/:pubkey", async (c) => {
  const pubkey = c.req.param("pubkey");
  if (!PUBKEY_LIKE.test(pubkey)) {
    return c.json({ error: "invalid pubkey" }, 400);
  }

  const sql = getSql(c.env.DATABASE_URL);

  const statsRows = (await sql`
    SELECT player, total_entries, rounds_played, rounds_won,
           total_won_cat, last_seen
      FROM player_stats
      WHERE player = ${pubkey}
      LIMIT 1
  `) as unknown as StatsRow[];

  const stats = statsRows[0];
  if (!stats) return c.json({ error: "not found" }, 404);

  // 5 most recent settled rounds where the player placed an entry.
  const recentRows = (await sql`
    SELECT r.round, r.status, r.winner, r.winner_payout, r.burned_amount,
           r.seed_amount, r.final_pot, r.total_entries, r.unique_players,
           r.started_at, r.ended_at, r.duration_sec,
           r.started_tx_signature, r.winning_entry_tx_signature, r.claim_tx_signature
      FROM rounds r
      WHERE r.status = 'settled'
        AND EXISTS (
          SELECT 1 FROM entries e
           WHERE e.round = r.round AND e.player = ${pubkey}
        )
      ORDER BY r.round DESC
      LIMIT 5
  `) as unknown as PastRoundRow[];

  c.header("Cache-Control", "public, max-age=30, stale-while-revalidate=300");
  return c.json({
    player: stats.player,
    totalEntries: stats.total_entries,
    roundsPlayed: stats.rounds_played,
    roundsWon: stats.rounds_won,
    totalWonCat: stats.total_won_cat,
    lastSeen: stats.last_seen
      ? Math.floor(new Date(stats.last_seen).getTime() / 1000)
      : 0,
    recentRounds: recentRows.map(toPastRound),
  });
});

export default players;
