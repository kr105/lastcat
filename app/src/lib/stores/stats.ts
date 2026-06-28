import { writable } from 'svelte/store';
import { API_BASE } from '$lib/solana/constants';

interface LifetimeStats {
	totalRounds: number;
	totalSettled: number;
	totalEntries: number;
	uniquePlayers: number;
	totalBurned: string;
}

interface StatsState {
	stats: LifetimeStats | null;
	loading: boolean;
	error: string | null;
}

const initial: StatsState = { stats: null, loading: false, error: null };

const MOCK: LifetimeStats = {
	totalRounds: 6,
	totalSettled: 5,
	totalEntries: 455,
	uniquePlayers: 24,
	totalBurned: '125000000000000',
};

const REFRESH_MS = 60_000;

function createStatsStore() {
	const { subscribe, set, update } = writable<StatsState>(initial);
	let timer: ReturnType<typeof setInterval> | null = null;

	async function load() {
		update((s) => ({ ...s, loading: true, error: null }));
		// In MOCK_MODE (no API_BASE configured) return deterministic
		// numbers so the UI is still navigable in local dev.
		if (!API_BASE) {
			set({ stats: MOCK, loading: false, error: null });
			return;
		}
		try {
			const res = await fetch(`${API_BASE}/api/stats`, { cache: 'no-store' });
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const stats = (await res.json()) as LifetimeStats;
			set({ stats, loading: false, error: null });
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'stats fetch failed';
			update((s) => ({ ...s, loading: false, error: msg }));
		}
	}

	return {
		subscribe,
		load,
		start() {
			if (timer) return;
			load().catch(() => {});
			timer = setInterval(() => load().catch(() => {}), REFRESH_MS);
		},
		stop() {
			if (timer) {
				clearInterval(timer);
				timer = null;
			}
		},
	};
}

export const statsStore = createStatsStore();
