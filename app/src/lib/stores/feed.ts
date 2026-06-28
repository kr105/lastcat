import { writable, derived } from 'svelte/store';
import type { FeedEntry } from '$lib/types';

const MAX_FEED_SIZE = 50;

interface FeedState {
	entries: FeedEntry[];
	// True until the bootstrap backfill has completed (success OR error).
	// Without this, the feed component can't distinguish "we haven't
	// asked the backend yet" from "the backend confirmed zero entries".
	// and flashes the "Waiting for the first cat to enter…" empty state
	// for a split second while the HTTP call is in flight.
	loading: boolean;
}

const initial: FeedState = { entries: [], loading: true };

function createFeedStore() {
	const { subscribe, update } = writable<FeedState>(initial);

	return {
		subscribe,

		addEntry: (entry: FeedEntry) => {
			update((s) => ({
				...s,
				loading: false,
				entries: [entry, ...s.entries].slice(0, MAX_FEED_SIZE),
			}));
		},

		setEntries: (entries: FeedEntry[]) => {
			update((s) => ({
				...s,
				loading: false,
				entries: entries.slice(0, MAX_FEED_SIZE),
			}));
		},

		// Called by the bootstrap path when the backfill either fails or
		// the API returns an empty list. flips `loading` off without
		// touching the entries array.
		finishLoading: () => {
			update((s) => ({ ...s, loading: false }));
		},
	};
}

export const feedStore = createFeedStore();
// Show only the latest 6 entries in the live feed. The store still
// keeps up to MAX_FEED_SIZE internally (for eventual "view all"),
// but the visible ticker-style feed caps at 6 with a slide-in
// animation when a new entry pushes the list.
export const recentFeed = derived(feedStore, ($f) => $f.entries.slice(0, 6));
// Full buffered feed (up to MAX_FEED_SIZE). Used for per-player counts
// like "your entries" and streak, which must NOT be capped at the 6
// the ticker shows.
export const bufferedFeed = derived(feedStore, ($f) => $f.entries);
export const feedLoading = derived(feedStore, ($f) => $f.loading);
// Number of distinct players in the feed buffer. Used by the timer
// pill so "1 player" isn't shown as "14 players" when the same wallet
// bought 14 keys. Capped by MAX_FEED_SIZE. for rounds with more
// than 50 entries this undercounts slightly, which is an acceptable
// trade-off until we expose a dedicated /api/rounds/:round endpoint
// for the in-flight round.
export const uniquePlayerCount = derived(feedStore, ($f) => {
	const seen = new Set<string>();
	for (const e of $f.entries) seen.add(e.player);
	return seen.size;
});
