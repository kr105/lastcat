import { writable } from 'svelte/store';
import type { PastRound } from '$lib/types';
import { API_BASE, DECIMALS } from '$lib/solana/constants';

/**
 * Store for the history of finished rounds.
 *
 * On-chain there is NO persistent record of past rounds. only the current
 * GameState lives in account storage. The indexer service (see
 * backend/indexer) watches RoundWon events and populates a Postgres table,
 * which the Hono API (backend/api) exposes as GET /api/rounds.
 *
 * When VITE_API_BASE is unset (local dev without a running API), we fall
 * back to the same deterministic mock list so the UI stays navigable.
 */

const MOCK_MODE = API_BASE === '';
const HISTORY_ENDPOINT = `${API_BASE}/api/rounds?limit=10`;

interface ApiPastRound extends Omit<PastRound, 'winnerPayout' | 'seedAmount' | 'finalPot' | 'burned'> {
	winnerPayout: string;
	seedAmount: string;
	finalPot: string;
	burned: string;
}

function rawAmountToNumber(value: string): number {
	const n = Number(value);
	if (!Number.isFinite(n)) throw new Error(`invalid token amount from API: ${value}`);
	return n;
}

function apiRoundToPastRound(r: ApiPastRound): PastRound {
	return {
		...r,
		winnerPayout: rawAmountToNumber(r.winnerPayout),
		seedAmount: rawAmountToNumber(r.seedAmount),
		finalPot: rawAmountToNumber(r.finalPot),
		burned: rawAmountToNumber(r.burned),
	};
}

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
let mockHistoryCache: PastRound[] | null = null;
let loadPromise: Promise<void> | null = null;

function getMockHistory(): PastRound[] {
	if (mockHistoryCache === null) mockHistoryCache = createMockHistory();
	return mockHistoryCache;
}

function createMockHistory(): PastRound[] {
	const now = Math.floor(Date.now() / 1000);
	const winners = [
		'7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV',
		'FGDe3SYWcRNHVtqZ84guoUmP5EJesXpJeQitNv5FQKK5',
		'9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286',
		'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
		'5gTPspC2ricuGWiYQ4Ghausg8fsq7uCrGgSVACatcoin',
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
		const winnerPayout = Math.floor((pot * 6000) / 10000);
		const burned = Math.floor((pot * 1000) / 10000);
		return {
			round: roundNum,
			winner: winners[i % winners.length],
			winnerPayout,
			seedAmount: pot - winnerPayout - burned,
			burned,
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

type Setter = (v: HistoryState) => void;
type Updater = (fn: (s: HistoryState) => HistoryState) => void;

async function doLoad(set: Setter, update: Updater): Promise<void> {
	update((s) => ({ ...s, loading: true, error: null }));

	if (MOCK_MODE) {
		// Simulate network latency so loading state is observable.
		await new Promise((r) => setTimeout(r, 300));
		set({ rounds: getMockHistory(), loading: false, error: null });
		return;
	}

	try {
		const res = await fetch(HISTORY_ENDPOINT, { cache: 'no-store' });
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const rawRounds = (await res.json()) as ApiPastRound[];
		const rounds = rawRounds.map(apiRoundToPastRound);
		set({ rounds, loading: false, error: null });
	} catch (err) {
		const msg = err instanceof Error ? err.message : 'Failed to load history';
		update((s) => ({ ...s, loading: false, error: msg }));
	}
}

function createHistoryStore() {
	const { subscribe, update, set } = writable<HistoryState>(initial);

	return {
		subscribe,

		async load() {
			if (loadPromise) return loadPromise;
			loadPromise = doLoad(set, update).finally(() => {
				loadPromise = null;
			});
			return loadPromise;
		},

		/**
		 * Fetch a single round by number for the /round/[id] detail page.
		 * In MOCK_MODE we lazy-load the list and pick from it; with a real
		 * backend this would hit GET /api/rounds/:id directly.
		 *
		 * Returns null only for 404 (round doesn't exist). Network and
		 * non-404 HTTP errors throw so the caller can distinguish "not found"
		 * from "backend unreachable". SvelteKit's load() maps a throw to
		 * the error page automatically.
		 */
		async fetchOne(roundNumber: number): Promise<PastRound | null> {
			if (MOCK_MODE) {
				return getMockHistory().find((r) => r.round === roundNumber) ?? null;
			}
			const res = await fetch(`${API_BASE}/api/rounds/${roundNumber}`, { cache: 'no-store' });
			if (res.status === 404) return null;
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return apiRoundToPastRound((await res.json()) as ApiPastRound);
		},
	};
}

export const historyStore = createHistoryStore();
