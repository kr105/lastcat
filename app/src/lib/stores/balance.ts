import { writable, derived } from 'svelte/store';
import { PublicKey } from '@solana/web3.js';
import { getConnection } from '$lib/solana/connection';
import { TOKEN_MINT, DECIMALS } from '$lib/solana/constants';
import { publicKey } from './wallet';

interface BalanceState {
	loading: boolean;
	rawAmount: number; // smallest units (with DECIMALS)
	uiAmount: number; // with decimals applied
	error: string | null;
	lastUpdated: number;
	hasAta: boolean; // whether the player's associated token account exists
}

const initial: BalanceState = {
	loading: false,
	rawAmount: 0,
	uiAmount: 0,
	error: null,
	lastUpdated: 0,
	hasAta: false,
};

const POLL_MS = 15_000;

const TOKEN_PROGRAM_ID_CLASSIC = new PublicKey(
	'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
);
const TOKEN_PROGRAM_ID_2022 = new PublicKey(
	'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
);
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
	'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'
);

let cachedTokenProgramId: PublicKey | null = null;

async function resolveTokenProgramId(): Promise<PublicKey> {
	if (cachedTokenProgramId) return cachedTokenProgramId;
	const conn = getConnection();
	const info = await conn.getAccountInfo(TOKEN_MINT);
	if (!info) throw new Error('mint not found');
	if (info.owner.equals(TOKEN_PROGRAM_ID_CLASSIC)) {
		cachedTokenProgramId = TOKEN_PROGRAM_ID_CLASSIC;
	} else if (info.owner.equals(TOKEN_PROGRAM_ID_2022)) {
		cachedTokenProgramId = TOKEN_PROGRAM_ID_2022;
	} else {
		throw new Error('unexpected mint owner');
	}
	return cachedTokenProgramId;
}

function getAssociatedTokenAddress(
	mint: PublicKey,
	owner: PublicKey,
	tokenProgramId: PublicKey
): PublicKey {
	const [ata] = PublicKey.findProgramAddressSync(
		[owner.toBuffer(), tokenProgramId.toBuffer(), mint.toBuffer()],
		ASSOCIATED_TOKEN_PROGRAM_ID
	);
	return ata;
}

function createBalanceStore() {
	const { subscribe, set, update } = writable<BalanceState>(initial);
	let pollTimer: ReturnType<typeof setInterval> | null = null;
	let activeOwner: string | null = null;
	let inFlight: Promise<void> | null = null;
	let inFlightOwner: string | null = null;

	async function fetchOnce(owner: PublicKey): Promise<void> {
		// Avoid stomping concurrent fetches for the same owner, but never let an
		// old wallet's in-flight request satisfy a new wallet's refresh.
		const ownerB58 = owner.toBase58();
		if (inFlight && inFlightOwner === ownerB58) return inFlight;
		const job = (async () => {
			update((s) => ({ ...s, loading: true, error: null }));
			try {
				const conn = getConnection();
				const programId = await resolveTokenProgramId();
				const ata = getAssociatedTokenAddress(TOKEN_MINT, owner, programId);
				const info = await conn.getAccountInfo(ata, 'confirmed');
				if (!info) {
					// No ATA = zero balance. Not an error: just means the
					// wallet has never held this token.
					if (activeOwner !== ownerB58) return;
					set({
						loading: false,
						rawAmount: 0,
						uiAmount: 0,
						error: null,
						lastUpdated: Date.now(),
						hasAta: false,
					});
					return;
				}
				// SPL token account layout: amount is u64 little-endian at
				// offset 64. Same for Token-2022 base layout.
				const buf = info.data;
				const lo = buf.readUInt32LE(64);
				const hi = buf.readUInt32LE(68);
				const raw = lo + hi * 2 ** 32;
				if (activeOwner !== ownerB58) return;
				set({
					loading: false,
					rawAmount: raw,
					uiAmount: raw / 10 ** DECIMALS,
					error: null,
					lastUpdated: Date.now(),
					hasAta: true,
				});
			} catch (err) {
				if (activeOwner !== ownerB58) return;
				const msg = err instanceof Error ? err.message : 'balance fetch failed';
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
		// Trigger an immediate refresh, e.g. after a successful enter_round.
		refresh: async () => {
			if (!activeOwner) return;
			await fetchOnce(new PublicKey(activeOwner));
		},
	};
}

export const balanceStore = createBalanceStore();

// Auto-bind to wallet connection state. When a wallet connects we
// start polling its balance; when it disconnects we tear down the
// poller and reset state.
if (typeof window !== 'undefined') {
	publicKey.subscribe((pk) => {
		if (pk) balanceStore.start(pk);
		else balanceStore.stop();
	});
}

export const playerBalance = derived(balanceStore, ($b) => $b.uiAmount);
export const playerBalanceRaw = derived(balanceStore, ($b) => $b.rawAmount);
export const balanceLoading = derived(balanceStore, ($b) => $b.loading);
export const playerHasAta = derived(balanceStore, ($b) => $b.hasAta);
export const balanceKnown = derived(balanceStore, ($b) => $b.lastUpdated > 0);
