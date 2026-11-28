import type { PublicKey } from "@solana/web3.js";

export interface GameState {
  lastBuyer: PublicKey;
  deadline: number; // unix timestamp (0 = waiting for first entry)
  potAmount: number; // token base units (cached, vault balance is source of truth)
  seedAmount: number; // token base units (cached)
  entryCount: number;
  round: number;
  isActive: boolean;
}

export interface FeedEntry {
  player: string; // base58 pubkey
  round: number;
  entryCount: number;
  potAmount: number;
  timerReset: number;
  timestamp: number; // unix timestamp
  txSignature: string;
}

/**
 * A finished round, enriched with everything the indexer/bot can derive
 * from the on-chain events (RoundStarted, KeyPurchased, RoundWon) plus
 * block timestamps. Shape mirrors the REST endpoints GET /api/rounds and
 * GET /api/rounds/:id (which send token amounts as strings; see history.ts).
 */
export interface PastRound {
  round: number;
  winner: string;                  // base58 pubkey
  winnerPayout: number;            // token base units, 60% of final pot
  seedAmount: number;              // token base units, seed_vault balance after settle
  finalPot: number;                // token base units, total pot when claim_pot ran
  burned: number;                  // token base units burned this round (10%)
  totalEntries: number;
  uniquePlayers: number;           // distinct buyer addresses this round
  startedAt: number;               // unix seconds, RoundStarted block time
  endedAt: number;                 // unix seconds, claim_pot block time
  durationSec: number;             // endedAt - startedAt
  claimTxSignature: string;        // claim_pot tx (the payout)
  winningEntryTxSignature: string; // last KeyPurchased tx (the winning entry)
}

// Sticky CTA states. The CTA only ever sends enter_round; settlement
// (claim_pot) and round starts are handled by the off-chain cranker.
export type CTAState =
  | "not-connected"
  | "enter"
  | "enter-critical"
  | "confirming";

export type TimerUrgency = "safe" | "warning" | "critical" | "expired";
