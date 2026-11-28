/**
 * Backfill loop.
 *
 * Walks all program signatures newer than the saved cursor in chronological
 * order and applies every decoded event to the database, saving the cursor
 * after each transaction.
 *
 * Processes transactions one-by-one inside per-tx transactions so a
 * crash mid-batch leaves the DB consistent. This is slower than batch
 * inserts but much simpler to reason about, and we're bounded by RPC
 * latency anyway; the DB is not the bottleneck.
 */

import type { Connection, PublicKey } from "@solana/web3.js";
import type { ConfirmedSignatureInfo } from "@solana/web3.js";
import { inTx, type Pool } from "./db.js";
import type { Cluster } from "./config.js";
import { load as loadCursor, save as saveCursor } from "./cursor.js";
import { fetchAndDecode, listSignaturesSince, type FetchedTx } from "./fetch.js";
import { applyEvent } from "./writer.js";

const FETCH_ATTEMPTS = 3;
const FETCH_RETRY_MS = 2_000;

export async function runBackfill(
  conn: Connection,
  pool: Pool,
  cluster: Cluster,
  programId: PublicKey,
  log: (msg: string) => void,
): Promise<void> {
  const cursor = await loadCursor(pool, cluster);
  log(
    `cursor at startup: ${
      cursor.lastSignature
        ? `${cursor.lastSignature.slice(0, 12)}… (slot ${cursor.lastSlot})`
        : "(empty, first run)"
    }`,
  );

  const sigs = await listSignaturesSince(conn, programId, cursor.lastSignature);
  if (sigs.length === 0) {
    log("nothing to backfill");
    return;
  }

  log(`backfill: ${sigs.length} signatures to scan (chronological)`);

  let scanned = 0;
  let applied = 0;
  let latestSig = cursor.lastSignature;

  for (const info of sigs) {
    if (info.err !== null) {
      // Failed transactions emit no events; move the cursor past them.
      await saveCursor(pool, cluster, info.signature, BigInt(info.slot));
      latestSig = info.signature;
      scanned++;
      continue;
    }

    const fetched = await fetchWithRetry(conn, info);
    if (!fetched) {
      // Stop rather than skip, so the cursor never moves past a
      // transaction that was not indexed. Live and reconcile keep covering
      // new traffic, and the next start resumes from here.
      log(
        `backfill: ${info.signature.slice(0, 12)}… unavailable from RPC, stopping at ${scanned}/${sigs.length}`,
      );
      break;
    }

    await inTx(pool, async (c) => {
      for (const event of fetched.events) {
        await applyEvent(c, event, fetched.meta);
        applied++;
      }
      await saveCursor(c, cluster, fetched.meta.signature, fetched.meta.slot);
    });

    latestSig = fetched.meta.signature;
    scanned++;

    if (scanned % 25 === 0) {
      log(`backfill progress: ${scanned}/${sigs.length} (${applied} events)`);
    }
  }

  log(
    `backfill done: scanned=${scanned}, events=${applied}, cursor=${
      latestSig ? latestSig.slice(0, 12) + "…" : "(none)"
    }`,
  );
}

/** `fetchAndDecode` with a few spaced retries for an RPC that briefly returns null. */
async function fetchWithRetry(
  conn: Connection,
  info: ConfirmedSignatureInfo,
): Promise<FetchedTx | null> {
  for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt++) {
    const fetched = await fetchAndDecode(conn, info);
    if (fetched) return fetched;
    if (attempt < FETCH_ATTEMPTS) {
      await new Promise((r) => setTimeout(r, FETCH_RETRY_MS));
    }
  }
  return null;
}
