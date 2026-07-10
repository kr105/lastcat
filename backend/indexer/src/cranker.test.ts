/**
 * Offline tests for the claim_pot pool-recipient comparator.
 *
 * This guards Codex-C2: the eligible held-time pool MUST be sorted in the
 * exact same canonical order the on-chain program uses (see
 * `eligible_top5` in programs/last-cat-standing/src/lib.rs -- held DESC,
 * then pubkey BYTES ascending via `to_bytes().cmp()`). If the cranker ever
 * sorts by `toBase58()` strings instead, the two orders can silently
 * diverge on a held-time tie and the settlement tx reverts with
 * PoolRecipientMismatch.
 *
 * Run with: `npx tsx src/cranker.test.ts`
 */

import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { compareHeldEntries, type HeldEntryLike } from "./cranker.js";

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
// This is exactly the divergence Codex-C2 flags: a base58 sort would put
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

// ── Summary ────────────────────────────────────────────────────────────────

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
} else {
  console.log("\nAll claim_pot comparator tests passed ✓");
}
