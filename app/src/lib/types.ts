import type { PublicKey } from '@solana/web3.js';

export interface GameState {
	authority: PublicKey;
	tokenMint: PublicKey;
	tokenDecimals: number;
	vault: PublicKey;
	seedVault: PublicKey;
	houseWallet: PublicKey;
	lastBuyer: PublicKey;
	deadline: number;       // unix timestamp (0 = waiting for first entry)
	potAmount: number;      // lamports (cached, vault balance is source of truth)
	seedAmount: number;     // lamports (cached)
	entryCount: number;
	round: number;
	minBuy: number;         // 1000 * 10^decimals
	isActive: boolean;
	bump: number;
}

export interface FeedEntry {
	player: string;         // base58 pubkey
	round: number;
	entryCount: number;
	potAmount: number;
	timerReset: number;
	timestamp: number;      // unix timestamp
	txSignature: string;
}

export type CTAState =
	| 'not-connected'
	| 'enter'
	| 'enter-critical'
	| 'confirming'
	| 'expired'
	| 'claim-winner'
	| 'claim-settle'
	| 'start-round'
	| 'seed-round';

export type TimerUrgency = 'safe' | 'warning' | 'critical' | 'expired';
