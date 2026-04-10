/**
 * Backfill loop.
 *
 * Walks all program signatures newer than the saved cursor in chronological
 * order and applies every decoded event to the database. On completion,
 * the cursor points at the most recent signature processed.
 *
 * Processes transactions one-by-one inside per-tx transactions so a
 * crash mid-batch leaves the DB consistent. This is slower than batch
 * inserts but much simpler to reason about, and we're bounded by RPC
 * latency anyway — the DB is not the bottleneck.
 */

import type { Connection, PublicKey } from "@solana/web3.js";
import type { PgClient } from "./db.js";
import { inTx } from "./db.js";
import type { Cluster } from "./config.js";
import { load as loadCursor, save as saveCursor } from "./cursor.js";
import { fetchAndDecode, listSignaturesSince } from "./fetch.js";
import { applyEvent } from "./writer.js";

export interface BackfillResult {
  scanned: number;
  applied: number;
  lastSignature: string | null;
  lastSlot: bigint | null;
}

export async function runBackfill(
  conn: Connection,
  client: PgClient,
  cluster: Cluster,
  programId: PublicKey,
  log: (msg: string) => void,
): Promise<BackfillResult> {
  const cursor = await loadCursor(client, cluster);
  log(
    `cursor at startup: ${
      cursor.lastSignature
        ? `${cursor.lastSignature.slice(0, 12)}… (slot ${cursor.lastSlot})`
        : "(empty — first run)"
    }`,
  );

  const sigs = await listSignaturesSince(conn, programId, cursor.lastSignature);
  if (sigs.length === 0) {
    log("nothing to backfill");
    return {
      scanned: 0,
      applied: 0,
      lastSignature: cursor.lastSignature,
      lastSlot: cursor.lastSlot,
    };
  }

  log(`backfill: ${sigs.length} signatures to scan (chronological)`);

  let scanned = 0;
  let applied = 0;
  let latestSig = cursor.lastSignature;
  let latestSlot = cursor.lastSlot;

  for (const info of sigs) {
    scanned++;
    const fetched = await fetchAndDecode(conn, info);
    if (!fetched) {
      // Failed tx or missing block time; still advance the cursor so we
      // don't rescan this signature forever.
      latestSig = info.signature;
      if (info.slot !== undefined) latestSlot = BigInt(info.slot);
      continue;
    }

    await inTx(client, async (c) => {
      for (const event of fetched.events) {
        await applyEvent(c, event, fetched.meta);
        applied++;
      }
      await saveCursor(c, cluster, fetched.meta.signature, fetched.meta.slot);
    });

    latestSig = fetched.meta.signature;
    latestSlot = fetched.meta.slot;

    if (scanned % 25 === 0) {
      log(`backfill progress: ${scanned}/${sigs.length} (${applied} events)`);
    }
  }

  log(
    `backfill done: scanned=${scanned}, events=${applied}, cursor=${
      latestSig ? latestSig.slice(0, 12) + "…" : "(none)"
    }`,
  );

  return {
    scanned,
    applied,
    lastSignature: latestSig,
    lastSlot: latestSlot,
  };
}
