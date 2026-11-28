/**
 * Event → database writer.
 *
 * Every handler is idempotent: re-processing the same transaction leaves
 * the database in the same state. This matters because:
 *
 *   - Live and reconcile both process recent signatures, so most
 *     transactions are applied twice, sometimes concurrently.
 *   - A crash/restart mid-batch must not double-count entries.
 *
 * Idempotency strategy:
 *   - `entries` is keyed by transaction signature and `pool_payouts` by
 *     (round, player); both insert with `ON CONFLICT DO NOTHING`.
 *   - RoundStarted only fills `rounds` columns that are still NULL.
 *   - RoundWon overwrites the settlement columns with values derived from
 *     the event and the current `entries`, so re-running it converges.
 */

import type { Queryable } from "./db.js";
import type {
  DecodedEvent,
  HeldTimePoolPaidEvent,
  KeyPurchasedEvent,
  RoundStartedEvent,
  RoundWonEvent,
} from "./events.js";

export interface TxMeta {
  signature: string;
  slot: bigint;
  blockTime: Date; // unix → Date; required, we refuse to write without it
}

/**
 * Apply a single decoded event to the database. Callers run a
 * transaction's events inside one `inTx` so they commit together (and, in
 * backfill, together with the cursor).
 *
 * Returns true when the call wrote state that was not there yet, false
 * when the event had already been applied.
 */
export async function applyEvent(
  db: Queryable,
  event: DecodedEvent,
  tx: TxMeta,
): Promise<boolean> {
  switch (event.kind) {
    case "RoundStarted":
      return applyRoundStarted(db, event, tx);
    case "KeyPurchased":
      return applyKeyPurchased(db, event, tx);
    case "HeldTimePoolPaid":
      return applyHeldTimePoolPaid(db, event, tx);
    case "RoundWon":
      return applyRoundWon(db, event, tx);
  }
}

// ── Handlers ───────────────────────────────────────────────────────────────

async function ensureRoundShell(db: Queryable, round: bigint): Promise<void> {
  // Guarantees a rounds row exists for the FKs in `entries` and
  // `pool_payouts`. Safe to call multiple times; later events enrich it.
  await db.query(
    `INSERT INTO rounds (round, status)
       VALUES ($1, 'active')
       ON CONFLICT (round) DO NOTHING`,
    [round.toString()],
  );
}

async function applyRoundStarted(
  db: Queryable,
  event: RoundStartedEvent,
  tx: TxMeta,
): Promise<boolean> {
  const res = await db.query(
    `INSERT INTO rounds (round, status, started_at, started_tx_signature)
       VALUES ($1, 'active', $2, $3)
       ON CONFLICT (round) DO UPDATE
         SET started_at           = COALESCE(rounds.started_at, EXCLUDED.started_at),
             started_tx_signature = COALESCE(rounds.started_tx_signature, EXCLUDED.started_tx_signature)
         WHERE rounds.started_at IS NULL OR rounds.started_tx_signature IS NULL`,
    [event.round.toString(), tx.blockTime, tx.signature],
  );
  return (res.rowCount ?? 0) > 0;
}

async function applyKeyPurchased(
  db: Queryable,
  event: KeyPurchasedEvent,
  tx: TxMeta,
): Promise<boolean> {
  await ensureRoundShell(db, event.round);

  // Unix seconds → Date for the new_deadline column.
  const deadline = new Date(Number(event.newDeadline) * 1000);

  // entry_index is the value of entry_count AT the moment of this event.
  // The program increments entry_count *before* emitting KeyPurchased,
  // so entry_count == 1 on the first entry of a round.
  const res = await db.query(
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
  return (res.rowCount ?? 0) > 0;
}

async function applyHeldTimePoolPaid(
  db: Queryable,
  event: HeldTimePoolPaidEvent,
  tx: TxMeta,
): Promise<boolean> {
  await ensureRoundShell(db, event.round);

  // claim_pot pays each eligible player at most once per round, so
  // (round, player) identifies the payout.
  const res = await db.query(
    `INSERT INTO pool_payouts (
        round, player, recipient_ata, amount, held_seconds,
        tx_signature, block_time
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (round, player) DO NOTHING`,
    [
      event.round.toString(),
      event.player.toBase58(),
      event.recipientAta.toBase58(),
      event.amount.toString(),
      event.heldSeconds.toString(),
      tx.signature,
      tx.blockTime,
    ],
  );
  return (res.rowCount ?? 0) > 0;
}

async function applyRoundWon(
  db: Queryable,
  event: RoundWonEvent,
  tx: TxMeta,
): Promise<boolean> {
  await ensureRoundShell(db, event.round);

  // Read the current status (to report whether this settles the round)
  // and derive unique_players from `entries`. A round is small (tens to
  // hundreds of entries) and the count is index-backed.
  const prev = await db.query<{ status: string; n: string }>(
    `SELECT r.status,
            (SELECT COUNT(DISTINCT e.player) FROM entries e WHERE e.round = r.round)::bigint AS n
       FROM rounds r
       WHERE r.round = $1`,
    [event.round.toString()],
  );
  const wasSettled = prev.rows[0]?.status === "settled";
  const uniquePlayers = Number(prev.rows[0]?.n ?? "0");

  // duration_sec only makes sense if we have both timestamps; compute
  // inline so it always lines up with what we store.
  await db.query(
    `UPDATE rounds
        SET status                     = 'settled',
            winner                     = $2,
            winner_payout              = $3,
            seed_amount                = $4,
            final_pot                  = $5,
            total_entries              = $6,
            unique_players             = $7,
            ended_at                   = $8,
            duration_sec               = CASE
              WHEN rounds.started_at IS NOT NULL THEN
                EXTRACT(EPOCH FROM ($8::timestamptz - rounds.started_at))::int
              ELSE NULL
            END,
            claim_tx_signature         = $9,
            burned                     = $10,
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
      event.seedAmount.toString(),
      event.finalPot.toString(),
      Number(event.totalEntries),
      uniquePlayers,
      tx.blockTime,
      tx.signature,
      event.burnCut.toString(),
    ],
  );
  return !wasSettled;
}

// ── Stats refresh ──────────────────────────────────────────────────────────

/**
 * Refresh the player_stats materialized view. Uses CONCURRENTLY so
 * /api/leaderboard and /api/players never block on the refresh. Requires
 * the unique index `player_stats_pk` (migration 0003).
 *
 * The indexer runs it on a timer (STATS_REFRESH_INTERVAL_MS, default 30s).
 */
export async function refreshPlayerStats(db: Queryable): Promise<void> {
  await db.query("REFRESH MATERIALIZED VIEW CONCURRENTLY player_stats");
}
