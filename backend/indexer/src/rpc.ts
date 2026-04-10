/**
 * Resilient fetch wrapper for Solana RPC endpoints.
 *
 * Devnet RPC providers (Helius, public devnet, QuickNode's free tier)
 * are all flaky enough that a single-endpoint Connection will lose data
 * during transient 5xx bursts. This wrapper:
 *
 *   1. Retries up to 4 times on 5xx / 429 with exponential backoff
 *   2. Falls back to a secondary endpoint (public devnet by default)
 *      if the primary keeps failing
 *
 * The same pattern is used by ops/scripts/devnet-restart-round.ts — if
 * you change behavior here, audit that script too.
 *
 * Usage:
 *   const conn = new Connection(rpcUrl, {
 *     commitment: "confirmed",
 *     fetch: makeResilientFetch(rpcUrl) as typeof fetch,
 *   });
 */

const PUBLIC_DEVNET = "https://api.devnet.solana.com";
const MAX_ATTEMPTS = 4;
const BACKOFF_BASE_MS = 500;

export function makeResilientFetch(
  primary: string,
  fallback: string = PUBLIC_DEVNET,
): typeof fetch {
  const targets = primary === fallback ? [primary] : [primary, fallback];

  type FetchInput = Parameters<typeof fetch>[0];
  type FetchInit = Parameters<typeof fetch>[1];

  return (async (
    input: FetchInput,
    init?: FetchInit,
  ): Promise<Response> => {
    let lastErr: unknown = null;

    for (const target of targets) {
      // Preserve body/headers/method, only swap the URL. Connection
      // always calls fetch with a string or Request, never URL object,
      // but we handle all three to be safe.
      const url: FetchInput =
        typeof input === "string" || input instanceof URL
          ? target
          : new Request(target, input);

      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        try {
          const res = await fetch(url, init);
          if (res.status >= 500 || res.status === 429) {
            // Transient — back off and retry on the same target. Drain
            // the body so the underlying connection can be reused.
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
      // All attempts on this target failed — try the next one.
    }

    throw lastErr ?? new Error("All RPC endpoints exhausted");
  }) as typeof fetch;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
