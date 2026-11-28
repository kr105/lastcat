/**
 * Offline tests for the event decoder.
 *
 * Avoids hitting Solana entirely: builds canonical Anchor event payloads
 * in-process using @coral-xyz/borsh layouts (the same library Anchor uses
 * internally) and asserts that the decoder produces the expected
 * normalized shapes.
 *
 * Anchor event wire format:
 *   bytes[0..8]   = event discriminator from the IDL
 *   bytes[8..]    = borsh-serialized struct fields in declaration order
 * The whole buffer is base64-encoded and emitted as
 *   "Program data: <base64>"
 *
 * Run with: `npm test` (or `npx tsx src/events.test.ts`)
 */

import * as borsh from "@coral-xyz/borsh";
import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import {
  IDL,
  decodeEventBase64,
  decodeEventsFromLogs,
  type HeldTimePoolPaidEvent,
  type KeyPurchasedEvent,
  type RoundStartedEvent,
  type RoundWonEvent,
} from "./events.js";

// ── Test harness ───────────────────────────────────────────────────────────

let failures = 0;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`  ✗ ${msg}`);
    failures++;
  }
}

function assertEq<T>(actual: T, expected: T, label: string) {
  const a = typeof actual === "bigint" ? actual.toString() : String(actual);
  const e = typeof expected === "bigint" ? expected.toString() : String(expected);
  if (a !== e) {
    console.error(`  ✗ ${label}: expected ${e}, got ${a}`);
    failures++;
  }
}

function section(name: string, fn: () => void) {
  console.log(`\n• ${name}`);
  fn();
}

// ── Manual Anchor event encoder (for tests only) ───────────────────────────

interface IdlEventMeta {
  name: string;
  discriminator: number[];
}

function getDiscriminator(eventName: string): Buffer {
  const events = (IDL as unknown as { events: IdlEventMeta[] }).events;
  const meta = events.find((e) => e.name === eventName);
  if (!meta) throw new Error(`Event not in IDL: ${eventName}`);
  return Buffer.from(meta.discriminator);
}

interface AnyLayout {
  encode(src: unknown, b: Buffer, offset?: number): number;
  span: number;
}

function encodeEvent(eventName: string, layout: AnyLayout, data: unknown): string {
  const body = Buffer.alloc(1024);
  const n = layout.encode(data, body);
  return Buffer.concat([getDiscriminator(eventName), body.slice(0, n)]).toString(
    "base64",
  );
}

// Layouts mirror the #[event] structs field-for-field, in declaration order.
// Borsh is order-sensitive, so this has to match programs/last-cat-standing
// exactly. If the IDL regenerates and the fields reorder, the tests here
// will start failing loudly, which is the point.
const keyPurchasedLayout = borsh.struct([
  borsh.publicKey("player"),
  borsh.u64("round"),
  borsh.u64("entry_count"),
  borsh.u64("pot_amount"),
  borsh.u64("seed_amount"),
  borsh.i64("new_deadline"),
  borsh.i64("timer_reset"),
]);

const roundStartedLayout = borsh.struct([
  borsh.u64("round"),
  borsh.u64("starting_pot_amount"),
  borsh.u64("seed_vault_remaining"),
]);

const roundWonLayout = borsh.struct([
  borsh.publicKey("winner"),
  borsh.u64("round"),
  borsh.u64("winner_payout"),
  borsh.u64("seed_amount"),
  borsh.u64("total_entries"),
  borsh.u64("final_pot"),
  borsh.u64("seed_cut"),
  borsh.u64("burn_cut"),
]);

const heldTimePoolPaidLayout = borsh.struct([
  borsh.u64("round"),
  borsh.publicKey("player"),
  borsh.publicKey("recipient_ata"),
  borsh.u64("amount"),
  borsh.u64("held_seconds"),
]);

// ── KeyPurchased ───────────────────────────────────────────────────────────

section("KeyPurchased round-trip", () => {
  const player = new PublicKey("7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV");
  const payload = encodeEvent("KeyPurchased", keyPurchasedLayout as AnyLayout, {
    player,
    round: new BN(3),
    entry_count: new BN(47),
    pot_amount: new BN("2450000000000"),
    seed_amount: new BN("123000000"),
    new_deadline: new BN(1_712_000_000),
    timer_reset: new BN(180),
  });

  const decoded = decodeEventBase64(payload);
  assert(decoded !== null, "decoder returned a value");
  assert(decoded?.kind === "KeyPurchased", "decoded.kind === KeyPurchased");

  const ev = decoded as KeyPurchasedEvent;
  assertEq(ev.player.toBase58(), player.toBase58(), "player");
  assertEq(ev.round, 3n, "round");
  assertEq(ev.entryCount, 47n, "entryCount");
  assertEq(ev.potAmount, 2_450_000_000_000n, "potAmount");
  assertEq(ev.seedAmount, 123_000_000n, "seedAmount");
  assertEq(ev.newDeadline, 1_712_000_000n, "newDeadline");
  assertEq(ev.timerReset, 180n, "timerReset");
});

// ── RoundStarted ───────────────────────────────────────────────────────────

section("RoundStarted round-trip (3-field shape)", () => {
  const payload = encodeEvent("RoundStarted", roundStartedLayout as AnyLayout, {
    round: new BN(4),
    starting_pot_amount: new BN("500000000000"),
    seed_vault_remaining: new BN(0),
  });
  const decoded = decodeEventBase64(payload);
  assert(decoded?.kind === "RoundStarted", "decoded.kind === RoundStarted");

  const ev = decoded as RoundStartedEvent;
  assertEq(ev.round, 4n, "round");
  assertEq(ev.startingPotAmount, 500_000_000_000n, "startingPotAmount");
  assertEq(ev.seedVaultRemaining, 0n, "seedVaultRemaining");
});

// ── RoundWon ───────────────────────────────────────────────────────────────

section("RoundWon round-trip including near-u64::MAX payout", () => {
  const winner = new PublicKey("FGDe3SYWcRNHVtqZ84guoUmP5EJesXpJeQitNv5FQKK5");
  const bigPayout = new BN("18446744073709551515"); // u64::MAX - 100
  const payload = encodeEvent("RoundWon", roundWonLayout as AnyLayout, {
    winner,
    round: new BN(3),
    winner_payout: bigPayout,
    seed_amount: new BN(50),
    total_entries: new BN(128),
    final_pot: new BN("18446744073709551565"),
    seed_cut: new BN(50),
    burn_cut: new BN(7),
  });
  const decoded = decodeEventBase64(payload);
  assert(decoded?.kind === "RoundWon", "decoded.kind === RoundWon");

  const ev = decoded as RoundWonEvent;
  assertEq(ev.winner.toBase58(), winner.toBase58(), "winner");
  assertEq(ev.round, 3n, "round");
  assertEq(ev.winnerPayout, 18_446_744_073_709_551_515n, "winnerPayout (near u64::MAX)");
  assertEq(ev.seedAmount, 50n, "seedAmount");
  assertEq(ev.totalEntries, 128n, "totalEntries");
  assertEq(ev.finalPot, 18_446_744_073_709_551_565n, "finalPot");
  assertEq(ev.seedCut, 50n, "seedCut");
  assertEq(ev.burnCut, 7n, "burnCut");
});

// ── HeldTimePoolPaid ───────────────────────────────────────────────────────

section("HeldTimePoolPaid round-trip", () => {
  const player = new PublicKey("FGDe3SYWcRNHVtqZ84guoUmP5EJesXpJeQitNv5FQKK5");
  const ata = new PublicKey("HzrKQBgrAXyhNAs8Tgy4ZjvHoE9DKPaYw96zZkUpYwav");
  const payload = encodeEvent("HeldTimePoolPaid", heldTimePoolPaidLayout as AnyLayout, {
    round: new BN(9),
    player,
    recipient_ata: ata,
    amount: new BN("18446744073709551000"),
    held_seconds: new BN(742),
  });
  const decoded = decodeEventBase64(payload);
  assert(decoded?.kind === "HeldTimePoolPaid", "decoded.kind === HeldTimePoolPaid");

  const ev = decoded as HeldTimePoolPaidEvent;
  assertEq(ev.round, 9n, "round");
  assertEq(ev.player.toBase58(), player.toBase58(), "player");
  assertEq(ev.recipientAta.toBase58(), ata.toBase58(), "recipientAta");
  assertEq(ev.amount, 18_446_744_073_709_551_000n, "amount (near u64::MAX)");
  assertEq(ev.heldSeconds, 742n, "heldSeconds");
});

// ── Garbage input ──────────────────────────────────────────────────────────

section("Garbage / unrelated payloads return null", () => {
  assert(decodeEventBase64("") === null, "empty string");
  assert(decodeEventBase64("not-base64!!!") === null, "invalid base64");
  assert(decodeEventBase64("aGVsbG8=") === null, "valid base64 but not an Anchor event");
});

// ── Log line scanning ──────────────────────────────────────────────────────

section("decodeEventsFromLogs skips non-event lines", () => {
  const keyPurchased = encodeEvent("KeyPurchased", keyPurchasedLayout as AnyLayout, {
    player: new PublicKey("9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286"),
    round: new BN(1),
    entry_count: new BN(1),
    pot_amount: new BN("1000000000"),
    seed_amount: new BN(0),
    new_deadline: new BN(1_712_000_600),
    timer_reset: new BN(600),
  });
  const roundWon = encodeEvent("RoundWon", roundWonLayout as AnyLayout, {
    winner: new PublicKey("HzrKQBgrAXyhNAs8Tgy4ZjvHoE9DKPaYw96zZkUpYwav"),
    round: new BN(1),
    winner_payout: new BN("900000000"),
    seed_amount: new BN("50000000"),
    total_entries: new BN(1),
    final_pot: new BN("1000000000"),
    seed_cut: new BN("100000000"),
    burn_cut: new BN("50000000"),
  });

  const logs = [
    "Program 11111111111111111111111111111111 invoke [1]",
    "Program log: enter_round",
    `Program data: ${keyPurchased}`,
    "Program log: some other log line",
    "Program data: aGVsbG8=", // unrelated base64
    `Program data: ${roundWon}`,
    "Program 11111111111111111111111111111111 success",
  ];

  const events = decodeEventsFromLogs(logs);
  assertEq(events.length, 2, "decoded 2 events total");
  assertEq(events[0]?.kind ?? "none", "KeyPurchased", "first event");
  assertEq(events[1]?.kind ?? "none", "RoundWon", "second event");
});

// ── Summary ────────────────────────────────────────────────────────────────

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
} else {
  console.log("\nAll event decoder tests passed ✓");
}
