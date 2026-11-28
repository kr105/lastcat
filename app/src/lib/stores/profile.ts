import { writable } from 'svelte/store';
import { API_BASE } from '$lib/solana/constants';
import { rawAmountToNumber } from '$lib/utils/format';

interface RecentRound {
	round: number;
	winner: string;
	winnerPayout: number;
	finalPot: number;
	totalEntries: number;
}

export interface ProfileData {
	player: string;
	totalEntries: number;
	roundsPlayed: number;
	roundsWon: number;
	totalWonCat: string; // string because the indexer returns numeric(40,0)
	lastSeen: number;
	recentRounds: RecentRound[];
}

// GET /api/players/:pubkey sends round amounts as strings (u64-safe).
interface ApiProfileData extends Omit<ProfileData, 'recentRounds'> {
	recentRounds: Array<Omit<RecentRound, 'winnerPayout' | 'finalPot'> & {
		winnerPayout: string;
		finalPot: string;
	}>;
}

function apiProfileToProfile(p: ApiProfileData): ProfileData {
	return {
		...p,
		recentRounds: p.recentRounds.map((r) => ({
			...r,
			winnerPayout: rawAmountToNumber(r.winnerPayout),
			finalPot: rawAmountToNumber(r.finalPot),
		})),
	};
}

interface ProfileState {
	visiblePubkey: string | null;
	data: ProfileData | null;
	loading: boolean;
	error: string | null;
	notFound: boolean;
}

const initial: ProfileState = {
	visiblePubkey: null,
	data: null,
	loading: false,
	error: null,
	notFound: false,
};

function createProfileStore() {
	const { subscribe, set, update } = writable<ProfileState>(initial);

	async function fetchProfile(pubkey: string) {
		if (!API_BASE) {
			// Without an API base the modal still opens but says so,
			// instead of showing an empty profile.
			update((s) => ({
				...s,
				loading: false,
				notFound: true,
				error: 'Profile API not configured (set VITE_API_BASE).',
			}));
			return;
		}
		update((s) => ({ ...s, loading: true, error: null, notFound: false, data: null }));
		try {
			const res = await fetch(`${API_BASE}/api/players/${pubkey}`, { cache: 'no-store' });
			if (res.status === 404) {
				update((s) => ({ ...s, loading: false, notFound: true }));
				return;
			}
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const data = apiProfileToProfile((await res.json()) as ApiProfileData);
			update((s) => ({ ...s, loading: false, data }));
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'profile fetch failed';
			update((s) => ({ ...s, loading: false, error: msg }));
		}
	}

	return {
		subscribe,
		show(pubkey: string) {
			set({
				visiblePubkey: pubkey,
				data: null,
				loading: true,
				error: null,
				notFound: false,
			});
			fetchProfile(pubkey).catch(() => {});
		},
		hide() {
			set(initial);
		},
	};
}

export const profileStore = createProfileStore();
