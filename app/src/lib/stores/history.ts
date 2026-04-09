import { writable } from 'svelte/store';
import type { PastRound } from '$lib/types';
import { DECIMALS } from '$lib/solana/constants';

/**
 * Store for the history of finished rounds.
 *
 * On-chain there is NO persistent record of past rounds — only the current
 * GameState lives in account storage. The bot that runs claim_pot is the
 * natural place to indexes RoundWon events into a small DB and expose them
 * via a REST endpoint. This store is wired to a mock for now; swap
 * `MOCK_MODE` off and point `HISTORY_ENDPOINT` at the real URL when ready.
 */

const MOCK_MODE = true;
const HISTORY_ENDPOINT = '/api/rounds?limit=10';

interface HistoryState {
	rounds: PastRound[];
	loading: boolean;
	error: string | null;
}

const initial: HistoryState = {
	rounds: [],
	loading: false,
	error: null,
};

// Cache for fetchOne so /round/[id] reads the same deterministic mock list.
let createMockHistoryCache: PastRound[] = [];

function createMockHistory(): PastRound[] {
	const now = Math.floor(Date.now() / 1000);
	const winners = [
		'7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV',
		'FGDe3SYWcRNHVtqZ84guoUmP5EJesXpJeQitNv5FQKK5',
		'9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286',
		'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
		'HzrKQBgrAXyhNAs8Tgy4ZjvHoE9DKPaYw96zZkUpYwav',
	];
	// Last 8 rounds, most recent first. Deterministic-ish so /round/N stays
	// stable across reloads when using mocked data.
	return Array.from({ length: 8 }, (_, i) => {
		const roundNum = 10 - i;
		const seed = roundNum * 137; // tiny pseudo-random offset
		const pot = (1_000_000 + (seed % 3000) * 1000) * 10 ** DECIMALS;
		const entries = 20 + (seed % 80);
		const durationSec = 1800 + (seed % 7200); // 30min..2h30
		const endedAt = now - i * 3600 * 6;
		return {
			round: roundNum,
			winner: winners[i % winners.length],
			winnerPayout: Math.floor((pot * 9000) / 10000),
			burnedAmount: Math.floor((pot * 500) / 10000),
			seedAmount: Math.floor((pot * 500) / 10000),
			finalPot: pot,
			totalEntries: entries,
			uniquePlayers: Math.max(1, Math.floor(entries * 0.6) + (seed % 5)),
			startedAt: endedAt - durationSec,
			endedAt,
			durationSec,
			claimTxSignature: `mock_claim_${roundNum}_${(seed * 7).toString(36)}`,
			winningEntryTxSignature: `mock_entry_${roundNum}_${(seed * 13).toString(36)}`,
		};
	});
}

function createHistoryStore() {
	const { subscribe, update, set } = writable<HistoryState>(initial);

	return {
		subscribe,

		async load() {
			update((s) => ({ ...s, loading: true, error: null }));

			if (MOCK_MODE) {
				// Simulate network latency so loading state is observable.
				await new Promise((r) => setTimeout(r, 300));
				if (createMockHistoryCache.length === 0) {
					createMockHistoryCache = createMockHistory();
				}
				set({ rounds: createMockHistoryCache, loading: false, error: null });
				return;
			}

			try {
				const res = await fetch(HISTORY_ENDPOINT);
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				const rounds: PastRound[] = await res.json();
				set({ rounds, loading: false, error: null });
			} catch (err) {
				const msg = err instanceof Error ? err.message : 'Failed to load history';
				update((s) => ({ ...s, loading: false, error: msg }));
			}
		},

		// Push a freshly-finalized round to the top (called when the bot
		// confirms a claim_pot, or when our own optimistic update fires).
		prepend(round: PastRound) {
			update((s) => ({ ...s, rounds: [round, ...s.rounds].slice(0, 50) }));
		},

		/**
		 * Fetch a single round by number for the /round/[id] detail page.
		 * In MOCK_MODE we lazy-load the list and pick from it; with a real
		 * backend this would hit GET /api/rounds/:id directly.
		 */
		async fetchOne(roundNumber: number): Promise<PastRound | null> {
			if (MOCK_MODE) {
				if (createMockHistoryCache.length === 0) {
					createMockHistoryCache = createMockHistory();
				}
				return createMockHistoryCache.find((r) => r.round === roundNumber) ?? null;
			}
			try {
				const res = await fetch(`/api/rounds/${roundNumber}`);
				if (res.status === 404) return null;
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				return await res.json();
			} catch {
				return null;
			}
		},

		reset: () => set(initial),
	};
}

export const historyStore = createHistoryStore();
