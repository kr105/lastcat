/**
 * Row → response shape mappers.
 *
 * Responses follow the frontend types in app/src/lib/types.ts, with one
 * deliberate difference: token amounts (numeric(40,0) columns) go out as
 * strings to keep u64 precision, and the app's stores convert them on read.
 *
 * The Neon HTTP driver applies pg's default type parsers: numeric and
 * bigint columns arrive as strings, int columns as numbers, and
 * timestamptz as Date. Timestamps leave as unix seconds.
 */

/** Column list for every query whose rows go through `toPastRound`. */
export const PAST_ROUND_COLUMNS = `round, winner, winner_payout, seed_amount, final_pot, burned,
       total_entries, unique_players, started_at, ended_at, duration_sec,
       winning_entry_tx_signature, claim_tx_signature`;

export interface PastRoundRow {
  round: string;
  winner: string | null;
  winner_payout: string | null;
  seed_amount: string | null;
  final_pot: string | null;
  burned: string | null;
  total_entries: number | null;
  unique_players: number | null;
  started_at: Date | null;
  ended_at: Date | null;
  duration_sec: number | null;
  winning_entry_tx_signature: string | null;
  claim_tx_signature: string | null;
}

export interface PastRoundResponse {
  round: number;
  winner: string;
  winnerPayout: string;
  seedAmount: string;
  finalPot: string;
  burned: string;
  totalEntries: number;
  uniquePlayers: number;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  claimTxSignature: string;
  winningEntryTxSignature: string;
}

export function toUnix(ts: Date | null): number {
  if (!ts) return 0;
  return Math.floor(ts.getTime() / 1000);
}

/**
 * Convert a settled rounds row into the public PastRound shape.
 *
 * Active rounds should never reach this mapper: the caller is expected
 * to filter by `status = 'settled'`. We still defensively coerce nulls
 * to safe defaults so the API doesn't 500 on a half-populated row.
 */
export function toPastRound(row: PastRoundRow): PastRoundResponse {
  return {
    round: Number(row.round),
    winner: row.winner ?? "",
    winnerPayout: row.winner_payout ?? "0",
    seedAmount: row.seed_amount ?? "0",
    finalPot: row.final_pot ?? "0",
    burned: row.burned ?? "0",
    totalEntries: row.total_entries ?? 0,
    uniquePlayers: row.unique_players ?? 0,
    startedAt: toUnix(row.started_at),
    endedAt: toUnix(row.ended_at),
    durationSec: row.duration_sec ?? 0,
    claimTxSignature: row.claim_tx_signature ?? "",
    winningEntryTxSignature: row.winning_entry_tx_signature ?? "",
  };
}

export interface EntryRow {
  tx_signature: string;
  round: string;
  player: string;
  entry_index: number;
  pot_amount: string;
  timer_reset: number;
  block_time: Date;
}

export interface FeedEntryResponse {
  player: string;
  round: number;
  entryCount: number;
  potAmount: string;
  timerReset: number;
  timestamp: number;
  txSignature: string;
}

export function toFeedEntry(row: EntryRow): FeedEntryResponse {
  return {
    player: row.player,
    round: Number(row.round),
    entryCount: row.entry_index,
    potAmount: row.pot_amount,
    timerReset: row.timer_reset,
    timestamp: toUnix(row.block_time),
    txSignature: row.tx_signature,
  };
}
