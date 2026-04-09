import { writable, derived } from 'svelte/store';
import type { FeedEntry } from '$lib/types';

const MAX_FEED_SIZE = 50;

function createMockFeed(): FeedEntry[] {
	const now = Math.floor(Date.now() / 1000);
	const players = [
		'7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV',
		'FGDe3SYWcRNHVtqZ84guoUmP5EJesXpJeQitNv5FQKK5',
		'9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286',
		'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
		'HzrKQBgrAXyhNAs8Tgy4ZjvHoE9DKPaYw96zZkUpYwav',
	];

	return Array.from({ length: 8 }, (_, i) => ({
		player: players[i % players.length],
		round: 3,
		entryCount: 47 - i,
		potAmount: (2_450_000 - i * 1000) * 1e6,
		timerReset: Math.max(30, 202 - i * 5),
		timestamp: now - i * 15,
		txSignature: `mock_tx_${i}_${Math.random().toString(36).slice(2)}`,
	}));
}

function createFeedStore() {
	const { subscribe, update } = writable<FeedEntry[]>(createMockFeed());

	return {
		subscribe,

		addEntry: (entry: FeedEntry) => {
			update((entries) => {
				const updated = [entry, ...entries];
				return updated.slice(0, MAX_FEED_SIZE);
			});
		},

		setEntries: (entries: FeedEntry[]) => {
			update(() => entries.slice(0, MAX_FEED_SIZE));
		},

		clear: () => {
			update(() => []);
		},
	};
}

export const feedStore = createFeedStore();
export const recentFeed = derived(feedStore, ($f) => $f.slice(0, 6));
