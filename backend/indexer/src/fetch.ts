/**
 * Shared helpers for turning a transaction signature into decoded events
 * ready for the writer. Used by backfill, live, and reconcile.
 */

import {
  Connection,
  PublicKey,
  type ConfirmedSignatureInfo,
  type VersionedTransactionResponse,
} from "@solana/web3.js";
import { decodeEventsFromLogs, type DecodedEvent } from "./events.js";
import type { TxMeta } from "./writer.js";

/**
 * A transaction we've fully fetched + decoded and are ready to persist.
 * `events` may be empty — for example the `initialize_game` or
 * `rotate_operators` instructions don't emit any of the indexed events.
 */
export interface FetchedTx {
  meta: TxMeta;
  events: DecodedEvent[];
}

/**
 * Fetch the full transaction and return its decoded events.
 *
 * Returns null when:
 *   - The transaction cannot be fetched (RPC returned null)
 *   - `block_time` is missing (Solana guarantees it for confirmed slots,
 *     but pathological RPC responses sometimes omit it — we refuse to
 *     index anything without a block time because the UI depends on it)
 *   - The transaction failed on-chain (we don't index reverted state)
 */
export async function fetchAndDecode(
  conn: Connection,
  info: ConfirmedSignatureInfo,
): Promise<FetchedTx | null> {
  // Failed txs emit no valid events. `ConfirmedSignatureInfo.err` is
  // non-null when the tx reverted — skip immediately.
  if (info.err !== null) return null;

  const tx = await conn.getTransaction(info.signature, {
    commitment: "confirmed",
    maxSupportedTransactionVersion: 0,
  });
  if (!tx) return null;
  if (tx.meta?.err) return null;

  // Prefer the in-transaction blockTime; fall back to the signature info
  // blockTime (both are Solana-side values for the same slot).
  const blockTimeSec = tx.blockTime ?? info.blockTime ?? null;
  if (blockTimeSec === null) return null;

  const logs = tx.meta?.logMessages ?? [];
  const events = decodeEventsFromLogs(logs);

  return {
    meta: {
      signature: info.signature,
      slot: BigInt(tx.slot),
      blockTime: new Date(blockTimeSec * 1000),
    },
    events,
  };
}

/**
 * Fetch every signature for `programId` that is newer than `untilSig`,
 * walking backwards in pages and then reversing to return them in
 * chronological order (oldest → newest).
 *
 * If `untilSig` is null, walks all the way back to the genesis of this
 * program. That's only expected once — on cold start of a fresh cluster.
 */
export async function listSignaturesSince(
  conn: Connection,
  programId: PublicKey,
  untilSig: string | null,
  pageSize = 1000,
): Promise<ConfirmedSignatureInfo[]> {
  const all: ConfirmedSignatureInfo[] = [];
  let before: string | undefined = undefined;

  // Loop is bounded by how much new history there is since `untilSig`.
  // Stops as soon as the RPC returns an empty page.
  for (;;) {
    const page = await conn.getSignaturesForAddress(programId, {
      limit: pageSize,
      before,
      ...(untilSig ? { until: untilSig } : {}),
    });
    if (page.length === 0) break;

    all.push(...page);

    // Paginate: next page is "older than the last signature in this page".
    before = page[page.length - 1]!.signature;

    // Safety valve: if the RPC ignores `until` for some reason, bail.
    if (page.length < pageSize) break;
  }

  // Chronological order: the writer depends on RoundStarted landing
  // before its KeyPurchased events, which requires oldest-first.
  return all.reverse();
}
