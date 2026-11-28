import { writable } from 'svelte/store';
import type { PastRound } from '$lib/types';
import {
	API_BASE,
	BURN_FEE_BPS,
	DECIMALS,
	POOL_FEE_BPS,
	WINNER_FEE_BPS
} from '$lib/solana/constants';
import { rawAmountToNumber } from '$lib/utils/format';

/**
 * Store for the history of finished rounds.
 *
 * On-chain there is no persistent record of past rounds: only the current
 * GameState lives in account storage. The indexer service (see
 * backend/indexer) watches RoundWon events and populates a Postgres table,
 * which the Hono API (backend/api) exposes as GET /api/rounds.
 *
 * In `vite dev` with VITE_API_BASE unset, the store serves a fixed mock
 * list so the UI stays navigable. A production build without an API base
 * reports an error instead; it never shows fabricated rounds.
 */

const MOCK_MODE = import.meta.env.DEV && API_BASE === '';
const NO_API_ERROR = 'History API not configured (VITE_API_BASE is empty).';
const HISTORY_ENDPOINT = `${API_BASE}/api/rounds?limit=10`;

interface ApiPastRound extends Omit<PastRound, 'winnerPayout' | 'seedAmount' | 'finalPot' | 'burned'> {
	winnerPayout: string;
	seedAmount: string;
	finalPot: string;
	burned: string;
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

// Cache so the list and /round/[id] read the same mock rounds.
let mockHistoryCache: PastRound[] | null = null;
let loadPromise: Promise<void> | null = null;

function getMockHistory(): PastRound[] {
	if (mockHistoryCache === null) mockHistoryCache = createMockHistory();
	return mockHistoryCache;
}

function createMockHistory(): PastRound[] {
	const now = Math.floor(Date.now() / 1000);
	// Randomly generated public keys with no known owner.
	const winners = [
		'9TARuLTfbiaE4QiGbPEvggMa7TbeethkwzWEukzxCqGm',
		'9ePEnTJkw4ZamivWeKaxEcFFqrpZ9GNkhGsQcCdLCghN',
		'EdKR8R1iXwyXRFyczR7d87Wf4KnK3eaB2ZxnqnwPrhFg',
		'J4eVJq8y9vk4LNpcQvGpcba9fkjLevWdpHwdFqH9CoYw',
		'CVVVsYnGUBUyb1RkDdHxpciBpm4agYCihtVG6QV3voMD',
	];
	// Last 8 rounds, most recent first. Amounts and winners depend only on
	// the round number, so /round/N shows the same data across reloads.
	return Array.from({ length: 8 }, (_, i) => {
		const roundNum = 10 - i;
		const seed = roundNum * 137; // tiny pseudo-random offset
		const pot = (1_000_000 + (seed % 3000) * 1000) * 10 ** DECIMALS;
		const entries = 20 + (seed % 80);
		const durationSec = 1800 + (seed % 7200); // 30min..2h30
		const endedAt = now - i * 3600 * 6;
		const winnerPayout = Math.floor((pot * WINNER_FEE_BPS) / 10000);
		const pool = Math.floor((pot * POOL_FEE_BPS) / 10000);
		const burned = Math.floor((pot * BURN_FEE_BPS) / 10000);
		return {
			round: roundNum,
			winner: winners[i % winners.length],
			winnerPayout,
			seedAmount: pot - winnerPayout - pool - burned,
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
		set({ rounds: getMockHistory(), loading: false, error: null });
		return;
	}
	if (!API_BASE) {
		set({ rounds: [], loading: false, error: NO_API_ERROR });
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
		 * In MOCK_MODE it picks from the mock list; with a real backend it
		 * hits GET /api/rounds/:id directly.
		 *
		 * Returns null only for 404 (round doesn't exist). Network errors,
		 * non-404 HTTP errors and a missing API base throw so the caller can
		 * distinguish "not found" from "backend unreachable". SvelteKit's
		 * load() maps a throw to the error page automatically.
		 */
		async fetchOne(roundNumber: number): Promise<PastRound | null> {
			if (MOCK_MODE) {
				return getMockHistory().find((r) => r.round === roundNumber) ?? null;
			}
			if (!API_BASE) throw new Error(NO_API_ERROR);
			const res = await fetch(`${API_BASE}/api/rounds/${roundNumber}`, { cache: 'no-store' });
			if (res.status === 404) return null;
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return apiRoundToPastRound((await res.json()) as ApiPastRound);
		},
	};
}

export const historyStore = createHistoryStore();
