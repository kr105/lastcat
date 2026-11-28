/**
 * Resilient fetch wrapper for Solana RPC endpoints.
 *
 * RPC providers return transient 5xx/429 bursts often enough that a bare
 * Connection drops backfill and reconcile calls. This wrapper:
 *
 *   1. Makes up to 4 attempts per endpoint on 5xx / 429 / network errors,
 *      with exponential backoff.
 *   2. On devnet only, falls back to the public devnet RPC if the primary
 *      keeps failing. Mainnet uses the primary alone: the program ID is
 *      the same on both clusters, so a fallback to any other cluster
 *      would return that cluster's history for the same address.
 *
 * The browser has the same wrapper in app/src/lib/solana/rpcFetch.ts, and
 * ops/scripts/devnet-restart-round.ts uses the devnet variant; keep them
 * in step when changing behavior here.
 */

import type { Cluster } from "./config.js";

const PUBLIC_DEVNET = "https://api.devnet.solana.com";
const MAX_ATTEMPTS = 4;
const BACKOFF_BASE_MS = 500;

export function makeResilientFetch(
  primary: string,
  cluster: Cluster,
): typeof fetch {
  const targets =
    cluster === "devnet" && primary !== PUBLIC_DEVNET
      ? [primary, PUBLIC_DEVNET]
      : [primary];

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
            // Transient: back off and retry on the same target. Drain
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
      // All attempts on this target failed; try the next one.
    }

    throw lastErr ?? new Error("All RPC endpoints exhausted");
  }) as typeof fetch;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
