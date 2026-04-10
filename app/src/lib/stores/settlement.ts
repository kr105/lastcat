import { writable, derived } from 'svelte/store';

/**
 * Tracks the most recent `RoundWon` event the frontend has seen.
 *
 * The RoundEndScreen uses this to flip its payout phase from
 * "processing" to "confirmed" when the cranker's `claim_pot` lands
 * on-chain for the round that just ended. Without this store the
 * screen falls back to a 10 s timeout that shows a "cranker offline"
 * warning — see RoundEndScreen.svelte for the detection logic.
 */

export interface SettlementRecord {
	round: number;
	winner: string; // base58
	winnerPayout: number; // lamports
	burned: number;
	seedAmount: number;
	totalEntries: number;
	txSignature: string;
	observedAt: number; // unix ms
}

const { subscribe, set } = writable<SettlementRecord | null>(null);

export const settlementStore = {
	subscribe,

	/**
	 * Record a RoundWon event. Called from the WS log subscription in
	 * `subscription.ts`. Later events overwrite earlier ones — the only
	 * caller that reads this store is the RoundEndScreen, which cares
	 * about the most-recent settlement for the round it's currently
	 * displaying.
	 */
	record(record: SettlementRecord): void {
		set(record);
	},

	reset(): void {
		set(null);
	},
};

export const latestSettlement = derived(settlementStore, ($s) => $s);
