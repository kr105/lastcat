import type { PublicKey } from "@solana/web3.js";

export interface GameState {
  authority: PublicKey;
  tokenMint: PublicKey;
  tokenDecimals: number;
  vault: PublicKey;
  seedVault: PublicKey;
  lastBuyer: PublicKey;
  deadline: number; // unix timestamp (0 = waiting for first entry)
  potAmount: number; // lamports (cached, vault balance is source of truth)
  seedAmount: number; // lamports (cached)
  entryCount: number;
  round: number;
  minBuy: number; // 1000 * 10^decimals
  isActive: boolean;
  bump: number;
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
 * block timestamps. Shape is the source of truth for the future REST
 * endpoints GET /api/rounds and GET /api/rounds/:id.
 */
export interface PastRound {
  round: number;
  winner: string;                  // base58 pubkey
  winnerPayout: number;            // lamports — 90% of final pot
  burnedAmount: number;            // lamports — 5% of final pot
  seedAmount: number;              // lamports — seed_vault balance after settle
  finalPot: number;                // lamports — total pot when claim_pot ran
  totalEntries: number;
  uniquePlayers: number;           // distinct buyer addresses this round
  startedAt: number;               // unix seconds — RoundStarted block time
  endedAt: number;                 // unix seconds — claim_pot block time
  durationSec: number;             // endedAt - startedAt
  claimTxSignature: string;        // claim_pot tx (the payout)
  winningEntryTxSignature: string; // last KeyPurchased tx (the winning entry)
}

// Sticky CTA states. Operator-gated actions (start_round, claim_pot, etc.)
// are intentionally absent — those live in the bot cranker, never the
// frontend. See feedback_settlement_bot_only memory for the rationale.
export type CTAState =
  | "not-connected"
  | "enter"
  | "enter-critical"
  | "confirming"
  | "expired";

export type TimerUrgency = "safe" | "warning" | "critical" | "expired";
