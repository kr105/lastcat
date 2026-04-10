import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';
import { historyStore } from '$lib/stores/history';

export const load: PageLoad = async ({ params }) => {
	const roundId = parseInt(params.id ?? '', 10);

	if (Number.isNaN(roundId) || roundId <= 0) {
		return { roundId, round: null, notFound: true };
	}

	try {
		const round = await historyStore.fetchOne(roundId);
		return {
			roundId,
			round,
			notFound: round === null,
		};
	} catch (err) {
		// fetchOne only throws on backend-unreachable / non-404 HTTP errors.
		// Bubble up to SvelteKit's error page so the user sees "backend down"
		// instead of a misleading "round not found".
		const msg = err instanceof Error ? err.message : 'Failed to load round';
		throw error(503, `Unable to reach round history service (${msg})`);
	}
};

// Dynamic route — can't enumerate all possible round ids at build time,
// so fall back to the SPA index.html for client-side rendering.
export const prerender = false;
