import { writable, derived } from 'svelte/store';
import { PublicKey } from '@solana/web3.js';
import { getConnection } from '$lib/solana/connection';
import { publicKey } from './wallet';

interface SolBalanceState {
	loading: boolean;
	lamports: number;
	error: string | null;
	lastUpdated: number;
}

const initial: SolBalanceState = { loading: false, lamports: 0, error: null, lastUpdated: 0 };

const POLL_MS = 15_000;

function createSolBalanceStore() {
	const { subscribe, set, update } = writable<SolBalanceState>(initial);
	let pollTimer: ReturnType<typeof setInterval> | null = null;
	let activeOwner: string | null = null;
	let inFlight: Promise<void> | null = null;
	let inFlightOwner: string | null = null;

	async function fetchOnce(owner: PublicKey): Promise<void> {
		const ownerB58 = owner.toBase58();
		if (inFlight && inFlightOwner === ownerB58) return inFlight;
		const job = (async () => {
			update((s) => ({ ...s, loading: true, error: null }));
			try {
				const conn = getConnection();
				const lamports = await conn.getBalance(owner, 'confirmed');
				if (activeOwner !== ownerB58) return;
				set({ loading: false, lamports, error: null, lastUpdated: Date.now() });
			} catch (err) {
				if (activeOwner !== ownerB58) return;
				const msg = err instanceof Error ? err.message : 'sol balance fetch failed';
				update((s) => ({ ...s, loading: false, error: msg }));
			}
		})();
		inFlightOwner = ownerB58;
		const tracked = job.finally(() => {
			if (inFlight === tracked) {
				inFlight = null;
				inFlightOwner = null;
			}
		});
		inFlight = tracked;
		return tracked;
	}

	function start(owner: PublicKey) {
		const b58 = owner.toBase58();
		if (activeOwner === b58 && pollTimer) return;
		stop();
		activeOwner = b58;
		fetchOnce(owner).catch(() => {});
		pollTimer = setInterval(() => {
			fetchOnce(owner).catch(() => {});
		}, POLL_MS);
	}

	function stop() {
		if (pollTimer) {
			clearInterval(pollTimer);
			pollTimer = null;
		}
		activeOwner = null;
		inFlightOwner = null;
		set(initial);
	}

	return {
		subscribe,
		start,
		stop,
		// Immediate refresh, e.g. from the pre-flight check or post-entry refresh.
		refresh: async () => {
			if (!activeOwner) return;
			await fetchOnce(new PublicKey(activeOwner));
		}
	};
}

export const solBalanceStore = createSolBalanceStore();

// Auto-bind to wallet connection, same pattern as the token balance store.
if (typeof window !== 'undefined') {
	publicKey.subscribe((pk) => {
		if (pk) solBalanceStore.start(pk);
		else solBalanceStore.stop();
	});
}

export const solBalanceLamports = derived(solBalanceStore, ($s) => $s.lamports);
export const solBalanceKnown = derived(solBalanceStore, ($s) => $s.lastUpdated > 0);
