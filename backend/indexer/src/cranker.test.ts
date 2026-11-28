/**
 * Offline tests for the settlement cranker:
 *   - the pool-recipient comparator (`compareHeldEntries`)
 *   - RoundStats decoding under the account name the cranker uses
 *   - the `reserveSettlementAttempt` upsert
 *
 * The eligible held-time pool must be sorted in the exact same canonical
 * order the on-chain program uses (see `eligible_top5` in
 * programs/last-cat-standing/src/lib.rs: held DESC,
 * then pubkey BYTES ascending via `to_bytes().cmp()`). If the cranker ever
 * sorts by `toBase58()` strings instead, the two orders can silently
 * diverge on a held-time tie and the settlement tx reverts with
 * PoolRecipientMismatch.
 *
 * Run with: `npm test` (or `npx tsx src/cranker.test.ts`)
 */

import * as fs from "fs";
import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import {
  ROUND_STATS_ACCOUNT,
  compareHeldEntries,
  reserveSettlementAttempt,
  type HeldEntryLike,
} from "./cranker.js";
import type { Queryable } from "./db.js";

// ── Test harness (mirrors events.test.ts) ───────────────────────────────────

let failures = 0;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`  ✗ ${msg}`);
    failures++;
  }
}

function assertEq<T>(actual: T, expected: T, label: string) {
  if (actual !== expected) {
    console.error(`  ✗ ${label}: expected ${String(expected)}, got ${String(actual)}`);
    failures++;
  }
}

function section(name: string, fn: () => void) {
  console.log(`\n• ${name}`);
  fn();
}

// ── Fixtures ─────────────────────────────────────────────────────────────

// Two real pubkeys picked because their raw-BYTE order is the OPPOSITE of
// their base58-STRING order: byte-wise A > B (A's first byte 120 > B's
// first byte 3), but base58-wise "97QRS..." < "E2agY..." because base58's
// leading-digit magnitude doesn't line up with the leading byte's value.
// This is exactly the divergence that matters: a base58 sort would put
// A before B on a held-time tie; the contract (and this comparator) put B
// before A.
const PLAYER_BYTE_HIGH = new PublicKey(
  Uint8Array.from([
    120, 129, 118, 135, 242, 204, 58, 163, 175, 155, 173, 235, 187, 92, 199,
    65, 77, 251, 245, 243, 255, 213, 43, 226, 1, 37, 225, 10, 67, 93, 98, 9,
  ]),
);
const PLAYER_BYTE_LOW = new PublicKey(
  Uint8Array.from([
    3, 86, 86, 125, 33, 214, 188, 72, 43, 177, 223, 124, 232, 13, 42, 161,
    228, 51, 39, 69, 156, 36, 251, 201, 175, 63, 84, 243, 55, 114, 138, 103,
  ]),
);

function entry(player: PublicKey, heldSeconds: number): HeldEntryLike {
  return { player, heldSeconds: new BN(heldSeconds) as unknown as HeldEntryLike["heldSeconds"] };
}

// ── Sanity: confirm the fixture actually diverges ───────────────────────────

section("fixture sanity: byte order and base58-string order disagree", () => {
  assert(
    Buffer.compare(PLAYER_BYTE_HIGH.toBuffer(), PLAYER_BYTE_LOW.toBuffer()) > 0,
    "PLAYER_BYTE_HIGH > PLAYER_BYTE_LOW in raw byte order",
  );
  assert(
    PLAYER_BYTE_HIGH.toBase58() < PLAYER_BYTE_LOW.toBase58(),
    "PLAYER_BYTE_HIGH < PLAYER_BYTE_LOW in base58-string order (the divergence this test guards against)",
  );
});

// ── compareHeldEntries ───────────────────────────────────────────────────

section("compareHeldEntries: pubkey BYTE order (not base58) breaks a held-time tie", () => {
  const entries = [entry(PLAYER_BYTE_HIGH, 100), entry(PLAYER_BYTE_LOW, 100)];
  entries.sort(compareHeldEntries);

  // Byte-ascending order (matches on-chain `to_bytes().cmp()`) puts the
  // byte-smaller pubkey first. A base58-string sort would have produced
  // the opposite order here (see the sanity check above).
  assertEq(
    entries[0]?.player.toBase58(),
    PLAYER_BYTE_LOW.toBase58(),
    "byte-smaller pubkey sorts first on a held-time tie",
  );
  assertEq(
    entries[1]?.player.toBase58(),
    PLAYER_BYTE_HIGH.toBase58(),
    "byte-larger pubkey sorts second on a held-time tie",
  );
});

section("compareHeldEntries: heldSeconds DESC takes priority over pubkey order", () => {
  // PLAYER_BYTE_LOW has the byte-smaller pubkey but the lower held time;
  // it must still sort AFTER PLAYER_BYTE_HIGH once held times differ.
  const entries = [entry(PLAYER_BYTE_LOW, 5), entry(PLAYER_BYTE_HIGH, 50)];
  entries.sort(compareHeldEntries);

  assertEq(
    entries[0]?.player.toBase58(),
    PLAYER_BYTE_HIGH.toBase58(),
    "higher heldSeconds sorts first regardless of pubkey bytes",
  );
  assertEq(
    entries[1]?.player.toBase58(),
    PLAYER_BYTE_LOW.toBase58(),
    "lower heldSeconds sorts second regardless of pubkey bytes",
  );
});

// ── RoundStats decode under the cranker's account name ─────────────────────
//
// runClaimPot() decodes RoundStats with ROUND_STATS_ACCOUNT inside a
// try/catch that treats any failure as "no eligible pool", so a wrong name
// would silently roll the held-time pool into seed on every settlement.
// Round-trip a fixture through the same Program setup with that constant.

const idl = JSON.parse(
  fs.readFileSync(new URL("./idl.json", import.meta.url), "utf8"),
);
const provider = new anchor.AnchorProvider(
  new Connection("http://127.0.0.1:8899", "confirmed"),
  new anchor.Wallet(Keypair.generate()),
  { commitment: "confirmed", preflightCommitment: "confirmed" },
);
const program = new anchor.Program(idl, provider) as unknown as {
  coder: {
    accounts: {
      encode: (accountName: string, account: unknown) => Promise<Buffer>;
      decode: (accountName: string, data: Buffer) => unknown;
    };
  };
};

// Two "real" leaderboard entries (reusing the byte-order fixtures above)
// plus the 4 zeroed padding entries the on-chain `top: [HeldEntry; 6]`
// fixed-size array always carries once fewer than 6 distinct players have
// held the crown.
const roundStatsFixture = {
  round: new BN(42),
  lastEntryTs: new BN(1_700_000_000),
  top: [
    { player: PLAYER_BYTE_HIGH, heldSeconds: new BN(321) },
    { player: PLAYER_BYTE_LOW, heldSeconds: new BN(123) },
    { player: PublicKey.default, heldSeconds: new BN(0) },
    { player: PublicKey.default, heldSeconds: new BN(0) },
    { player: PublicKey.default, heldSeconds: new BN(0) },
    { player: PublicKey.default, heldSeconds: new BN(0) },
  ],
  bump: 255,
};

let encodedRoundStats: Buffer | null = null;
let encodeError = "";
try {
  encodedRoundStats = await program.coder.accounts.encode(
    ROUND_STATS_ACCOUNT,
    roundStatsFixture,
  );
} catch (err) {
  encodeError = err instanceof Error ? err.message : String(err);
}

section(
  `RoundStats round-trips under ROUND_STATS_ACCOUNT ("${ROUND_STATS_ACCOUNT}")`,
  () => {
    assert(
      encodedRoundStats !== null,
      `encode(ROUND_STATS_ACCOUNT) failed: ${encodeError}`,
    );
    if (!encodedRoundStats) return;

    const decoded = program.coder.accounts.decode(
      ROUND_STATS_ACCOUNT,
      encodedRoundStats,
    ) as {
      round: BN;
      top: { player: PublicKey; heldSeconds: BN }[];
    };

    assertEq(decoded.round.toString(), "42", "round round-trips");
    assertEq(
      decoded.top[0]?.player.toBase58(),
      PLAYER_BYTE_HIGH.toBase58(),
      "top[0].player round-trips",
    );
    assertEq(
      decoded.top[0]?.heldSeconds.toString(),
      "321",
      "top[0].heldSeconds round-trips",
    );
    assertEq(
      decoded.top[1]?.player.toBase58(),
      PLAYER_BYTE_LOW.toBase58(),
      "top[1].player round-trips",
    );
    assertEq(
      decoded.top[1]?.heldSeconds.toString(),
      "123",
      "top[1].heldSeconds round-trips",
    );
  },
);

// ── reserveSettlementAttempt: retry failed/stale attempts ──────────────────
//
// A plain `INSERT ... ON CONFLICT (cluster, round) DO NOTHING` would treat
// ANY pre-existing row ('sent', 'failed', even a stray leftover from a
// crashed process) as "already reserved" and never retry claim_pot, so a
// single transient failure (dropped tx, RPC hiccup) would permanently
// wedge that round. `reserveSettlementAttempt` instead makes 'failed' and
// stale 'sent' rows (no `updateSettlementAttempt` landed within the retry
// window) retryable via `ON CONFLICT ... DO UPDATE ... WHERE
// <retry-eligible>`, while a 'confirmed' row (or a fresh 'sent' still
// inside the window) matches neither WHERE arm, so Postgres performs no
// update: `rowCount` comes back 0 and the caller correctly sees "not
// reserved".
//
// There's no live Postgres here, so this can't exercise the actual WHERE
// evaluation; it pins (a) the SQL text so a regression back to
// `DO NOTHING` (or a dropped WHERE arm) fails loudly, and (b) that
// `reserveSettlementAttempt` correctly turns `rowCount` into the
// reserved/not-reserved boolean the cranker's call site depends on.

type FakeQueryCall = { sql: string; params: unknown[] };

function makeFakeDb(rowCount: number): { db: Queryable; calls: FakeQueryCall[] } {
  const calls: FakeQueryCall[] = [];
  const db = {
    query: async (sql: string, params: unknown[]) => {
      calls.push({ sql, params });
      return { rowCount, rows: [] };
    },
  } as unknown as Queryable;
  return { db, calls };
}

const retryableDb = makeFakeDb(1);
const retryableReserved = await reserveSettlementAttempt(
  retryableDb.db,
  "mainnet",
  "7",
);

const terminalDb = makeFakeDb(0);
const terminalReserved = await reserveSettlementAttempt(
  terminalDb.db,
  "mainnet",
  "7",
);

section(
  "reserveSettlementAttempt: upserts with a retry-eligible WHERE clause instead of DO NOTHING",
  () => {
    const sql = retryableDb.calls[0]?.sql ?? "";
    assert(
      sql.includes("ON CONFLICT (cluster, round) DO UPDATE"),
      'must upsert on conflict, not "DO NOTHING": DO NOTHING lets a ' +
        "single stuck row permanently block settlement of that round",
    );
    assert(
      sql.includes("status = 'failed'"),
      "retry WHERE clause must allow a 'failed' attempt to be retried",
    );
    assert(
      sql.includes("updated_at < now() - interval '2 minutes'"),
      "retry WHERE clause must allow a stale 'sent' attempt (crashed " +
        "mid-flight) to be retried once the window elapses",
    );
    assert(
      !/do\s+nothing/i.test(sql),
      'must not fall back to "DO NOTHING" on conflict',
    );
  },
);

section(
  "reserveSettlementAttempt: rowCount > 0 (fresh insert or retry-eligible update) => reserved",
  () => {
    assertEq(
      retryableReserved,
      true,
      "an inserted or retry-eligible updated row must be reported as reserved",
    );
  },
);

section(
  "reserveSettlementAttempt: rowCount 0 (confirmed, or sent within the retry window) => NOT reserved",
  () => {
    assertEq(
      terminalReserved,
      false,
      "a confirmed round (or a fresh in-flight 'sent' attempt) must never " +
        "be reported as reserved: confirmed stays terminal and claim_pot " +
        "is never re-fired against it",
    );
  },
);

// ── Summary ────────────────────────────────────────────────────────────────

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
} else {
  console.log("\nAll cranker tests passed ✓");
}
