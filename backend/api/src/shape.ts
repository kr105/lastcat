/**
 * Row → response shape mappers.
 *
 * The API's job is to present the frontend types defined in
 * app/src/lib/types.ts verbatim. Postgres returns numeric() as strings
 * by default (via the HTTP driver), which is exactly what we want —
 * no u64 truncation risk, no BN dance. But we have to convert those
 * strings to JS `number` for the exact fields the frontend types
 * declare as numbers, and leave the big-amount fields as strings
 * (even though the current frontend types say `number`, the spec
 * explicitly says "numeric fields serialize as strings" to avoid
 * precision loss — the frontend consumers will adapt).
 *
 * Timestamps: the frontend types use unix seconds as `number`. Postgres
 * returns `timestamptz` as ISO strings; we convert to unix seconds here.
 */

export interface PastRoundRow {
  round: string;
  status: string;
  winner: string | null;
  winner_payout: string | null;
  burned_amount: string | null;
  seed_amount: string | null;
  final_pot: string | null;
  total_entries: number | null;
  unique_players: number | null;
  started_at: string | null;
  ended_at: string | null;
  duration_sec: number | null;
  started_tx_signature: string | null;
  winning_entry_tx_signature: string | null;
  claim_tx_signature: string | null;
}

export interface PastRoundResponse {
  round: number;
  winner: string;
  winnerPayout: string;
  burnedAmount: string;
  seedAmount: string;
  finalPot: string;
  totalEntries: number;
  uniquePlayers: number;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  claimTxSignature: string;
  winningEntryTxSignature: string;
}

function toUnix(iso: string | null): number {
  if (!iso) return 0;
  return Math.floor(new Date(iso).getTime() / 1000);
}

/**
 * Convert a settled rounds row into the public PastRound shape.
 *
 * Active rounds should never reach this mapper — the caller is expected
 * to filter by `status = 'settled'`. We still defensively coerce nulls
 * to safe defaults so the API doesn't 500 on a half-populated row.
 */
export function toPastRound(row: PastRoundRow): PastRoundResponse {
  return {
    round: Number(row.round),
    winner: row.winner ?? "",
    winnerPayout: row.winner_payout ?? "0",
    burnedAmount: row.burned_amount ?? "0",
    seedAmount: row.seed_amount ?? "0",
    finalPot: row.final_pot ?? "0",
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
  block_time: string;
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
