import { writable } from 'svelte/store';
import type { DecodedRoundStats } from '$lib/solana/coder';

function createRoundStatsStore() {
	const { subscribe, set } = writable<DecodedRoundStats | null>(null);
	return {
		subscribe,
		set: (rs: DecodedRoundStats | null) => set(rs)
	};
}

export const roundStatsStore = createRoundStatsStore();
