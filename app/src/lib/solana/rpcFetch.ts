/**
 * Resilient fetch for Solana RPC in the browser.
 *
 * Mirrors backend/indexer/src/rpc.ts and ops/scripts/devnet-restart-round.ts.
 * Devnet RPC providers (Helius included) are flaky enough that a
 * single-endpoint Connection will surface 503s directly to the UI.
 *
 * Behavior:
 *   1. Up to 4 attempts per endpoint on 5xx / 429 / network errors,
 *      with exponential backoff.
 *   2. Fall back to a secondary endpoint if the primary keeps failing.
 *      On devnet we fall back to api.devnet.solana.com; on mainnet we
 *      do not fall back (only the primary is used) because the public
 *      mainnet RPC is not a safe default for production traffic.
 */

const PUBLIC_DEVNET = 'https://api.devnet.solana.com';
const MAX_ATTEMPTS = 4;
const BACKOFF_BASE_MS = 400;

export function makeResilientFetch(
	primary: string,
	cluster: 'devnet' | 'mainnet'
): typeof fetch {
	const targets = cluster === 'devnet' && primary !== PUBLIC_DEVNET
		? [primary, PUBLIC_DEVNET]
		: [primary];

	return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		let lastErr: unknown = null;

		for (const target of targets) {
			// Connection always calls fetch with the endpoint string plus
			// a body in init; we preserve body/headers/method and just
			// swap the URL to the current target.
			const url: RequestInfo | URL =
				typeof input === 'string' || input instanceof URL
					? target
					: new Request(target, input);

			for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
				try {
					const res = await fetch(url, init);
					if (res.status >= 500 || res.status === 429) {
						await res.body?.cancel().catch(() => {});
						await sleep(BACKOFF_BASE_MS * 2 ** attempt);
						continue;
					}
					return res;
				} catch (err) {
					lastErr = err;
					await sleep(BACKOFF_BASE_MS * 2 ** attempt);
				}
			}
		}

		throw lastErr ?? new Error('All RPC endpoints exhausted');
	}) as typeof fetch;
}

function sleep(ms: number): Promise<void> {
	return new Promise((r) => setTimeout(r, ms));
}
