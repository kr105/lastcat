/**
 * Event → database writer.
 *
 * Every function here is idempotent: re-processing the same transaction
 * must leave the database in the same state. This matters because:
 *
 *   - Backfill and live can race on the same signature briefly.
 *   - The 30s reconcile sweep re-scans recent signatures on purpose.
 *   - A crash/restart mid-batch must not double-count entries.
 *
 * Idempotency strategy:
 *   - `entries` uses the transaction signature as the primary key →
 *     `ON CONFLICT DO NOTHING` makes repeated inserts a no-op.
 *   - `rounds` uses `ON CONFLICT DO UPDATE` and only overwrites fields
 *     that the event itself owns (status + per-event columns), so partial
 *     state is always monotonic.
 */

import type { PgClient } from "./db.js";
import type {
  DecodedEvent,
  KeyPurchasedEvent,
  RoundStartedEvent,
  RoundWonEvent,
} from "./events.js";

export interface TxMeta {
  signature: string;
  slot: bigint;
  blockTime: Date; // unix → Date; required — we refuse to write without it
}

/**
 * Apply a single decoded event to the database. The caller is expected
 * to wrap a batch of these in a transaction (see `inTx` in db.ts) so the
 * cursor advances atomically with the writes.
 */
export async function applyEvent(
  client: PgClient,
  event: DecodedEvent,
  tx: TxMeta,
): Promise<void> {
  switch (event.kind) {
    case "RoundStarted":
      return applyRoundStarted(client, event, tx);
    case "KeyPurchased":
      return applyKeyPurchased(client, event, tx);
    case "RoundWon":
      return applyRoundWon(client, event, tx);
  }
}

// ── Handlers ───────────────────────────────────────────────────────────────

async function ensureRoundShell(
  client: PgClient,
  round: bigint,
): Promise<void> {
  // Guarantees a rounds row exists for FK targets in `entries`. Safe to
  // call multiple times — subsequent events enrich the row.
  await client.query(
    `INSERT INTO rounds (round, status)
       VALUES ($1, 'active')
       ON CONFLICT (round) DO NOTHING`,
    [round.toString()],
  );
}

async function applyRoundStarted(
  client: PgClient,
  event: RoundStartedEvent,
  tx: TxMeta,
): Promise<void> {
  await client.query(
    `INSERT INTO rounds (round, status, started_at, started_tx_signature)
       VALUES ($1, 'active', $2, $3)
       ON CONFLICT (round) DO UPDATE
         SET started_at           = COALESCE(rounds.started_at, EXCLUDED.started_at),
             started_tx_signature = COALESCE(rounds.started_tx_signature, EXCLUDED.started_tx_signature)`,
    [event.round.toString(), tx.blockTime, tx.signature],
  );
}

async function applyKeyPurchased(
  client: PgClient,
  event: KeyPurchasedEvent,
  tx: TxMeta,
): Promise<void> {
  await ensureRoundShell(client, event.round);

  // Unix seconds → Date for the new_deadline column.
  const deadline = new Date(Number(event.newDeadline) * 1000);

  // entry_index is the value of entry_count AT the moment of this event.
  // The program increments entry_count *before* emitting KeyPurchased,
  // so entry_count == 1 on the first entry of a round.
  await client.query(
    `INSERT INTO entries (
        tx_signature, round, player, entry_index,
        pot_amount, timer_reset, new_deadline, slot, block_time
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (tx_signature) DO NOTHING`,
    [
      tx.signature,
      event.round.toString(),
      event.player.toBase58(),
      Number(event.entryCount), // entry_index is int
      event.potAmount.toString(),
      Number(event.timerReset),
      deadline,
      tx.slot.toString(),
      tx.blockTime,
    ],
  );
}

async function applyRoundWon(
  client: PgClient,
  event: RoundWonEvent,
  tx: TxMeta,
): Promise<void> {
  await ensureRoundShell(client, event.round);

  // final_pot = winner_payout + burned + seed_amount (matches on-chain
  // split: 90/5/5). We derive it once here so /api/rounds/:id doesn't
  // have to compute it.
  const finalPot =
    event.winnerPayout + event.burned + event.seedAmount;

  // Derive unique_players from the entries table. Ok to do inline — a
  // single round is small (tens to hundreds of entries), index-backed.
  const uniqRes = await client.query<{ n: string }>(
    `SELECT COUNT(DISTINCT player)::bigint AS n
       FROM entries
       WHERE round = $1`,
    [event.round.toString()],
  );
  const uniquePlayers = Number(uniqRes.rows[0]?.n ?? "0");

  // duration_sec only makes sense if we have both timestamps; compute
  // inline so it always lines up with what we store.
  await client.query(
    `UPDATE rounds
        SET status                     = 'settled',
            winner                     = $2,
            winner_payout              = $3,
            burned_amount              = $4,
            seed_amount                = $5,
            final_pot                  = $6,
            total_entries              = $7,
            unique_players             = $8,
            ended_at                   = $9,
            duration_sec               = CASE
              WHEN rounds.started_at IS NOT NULL THEN
                EXTRACT(EPOCH FROM ($9::timestamptz - rounds.started_at))::int
              ELSE NULL
            END,
            claim_tx_signature         = $10,
            winning_entry_tx_signature = COALESCE(
              rounds.winning_entry_tx_signature,
              (SELECT e.tx_signature
                 FROM entries e
                 WHERE e.round = $1
                 ORDER BY e.entry_index DESC
                 LIMIT 1)
            )
      WHERE round = $1`,
    [
      event.round.toString(),
      event.winner.toBase58(),
      event.winnerPayout.toString(),
      event.burned.toString(),
      event.seedAmount.toString(),
      finalPot.toString(),
      Number(event.totalEntries),
      uniquePlayers,
      tx.blockTime,
      tx.signature,
    ],
  );
}

// ── Stats refresh ──────────────────────────────────────────────────────────

/**
 * Refresh the player_stats materialized view. Uses CONCURRENTLY so
 * /api/leaderboard never blocks on the refresh. Requires the unique
 * index `player_stats_pk` that the migration already creates.
 *
 * Kept as a standalone call so the caller can decide how often to run
 * it (the spec says every ~30s).
 */
export async function refreshPlayerStats(client: PgClient): Promise<void> {
  await client.query("REFRESH MATERIALIZED VIEW CONCURRENTLY player_stats");
}
