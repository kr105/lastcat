/**
 * Anchor event decoder for the last-cat-standing program.
 *
 * The IDL is frozen locally at ./idl.json, copied from
 * target/idl/last_cat_standing.json during `npm run sync-idl`. Freezing
 * means the Docker image does not need the Anchor build artifacts at
 * runtime, and the deployed indexer is pinned to the IDL shape it was
 * built against.
 *
 * The program emits four event types, all indexed here:
 *   - RoundStarted:     every successful start_round
 *   - KeyPurchased:     every successful enter_round
 *   - HeldTimePoolPaid: claim_pot, once per held-time pool recipient paid
 *   - RoundWon:         every successful claim_pot
 *
 * Anchor encodes events as base64-encoded payloads inside a log line of
 * the form `Program data: <base64>`. Each payload is an 8-byte
 * discriminator followed by the borsh-serialized struct. The BorshEventCoder
 * takes care of matching the discriminator and decoding into the struct,
 * with field names exactly as the IDL spells them (snake_case).
 */

import { BorshEventCoder, Idl } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import idlJson from "./idl.json" with { type: "json" };

// ── IDL ────────────────────────────────────────────────────────────────────

// The JSON import is typed by its literal shape, which TypeScript cannot
// match to Anchor's `Idl`; cast once at the boundary.
export const IDL = idlJson as unknown as Idl;

const coder = new BorshEventCoder(IDL);

// ── Typed event shapes ─────────────────────────────────────────────────────
// These mirror the #[event] structs in programs/last-cat-standing/src/lib.rs.
// u64/i64 come through as bn.js BN instances; we normalize to bigint for DB
// insertion and downstream arithmetic, because Postgres numeric(40,0) and
// JS BigInt are both well-behaved across the full u64 range while JS
// `number` is not.

export interface KeyPurchasedEvent {
  kind: "KeyPurchased";
  player: PublicKey;
  round: bigint;
  entryCount: bigint;
  potAmount: bigint;
  seedAmount: bigint;
  newDeadline: bigint; // unix seconds (signed)
  timerReset: bigint; // seconds (signed)
}

export interface RoundStartedEvent {
  kind: "RoundStarted";
  round: bigint;
  startingPotAmount: bigint;
  seedVaultRemaining: bigint;
}

export interface RoundWonEvent {
  kind: "RoundWon";
  winner: PublicKey;
  round: bigint;
  winnerPayout: bigint;
  seedAmount: bigint; // seed_vault balance after settlement, not this round's cut
  totalEntries: bigint;
  finalPot: bigint;
  seedCut: bigint;
  burnCut: bigint;
}

export interface HeldTimePoolPaidEvent {
  kind: "HeldTimePoolPaid";
  round: bigint;
  player: PublicKey;
  recipientAta: PublicKey;
  amount: bigint;
  heldSeconds: bigint;
}

export type DecodedEvent =
  | KeyPurchasedEvent
  | RoundStartedEvent
  | RoundWonEvent
  | HeldTimePoolPaidEvent;

// ── Decoder ────────────────────────────────────────────────────────────────

interface RawDecoded {
  name: string;
  data: Record<string, unknown>;
}

/**
 * Decode a single base64 event payload (the string that follows
 * "Program data: " in a log line) into a typed `DecodedEvent`.
 *
 * Returns `null` if the payload does not match any known event, for
 * example `Program data:` lines emitted by other programs.
 */
export function decodeEventBase64(base64: string): DecodedEvent | null {
  let raw: RawDecoded | null;
  try {
    raw = coder.decode(base64) as RawDecoded | null;
  } catch {
    return null;
  }
  if (!raw) return null;
  return normalize(raw);
}

/**
 * Decode every program event from a transaction's log messages, in
 * emission order.
 *
 * Each event is one `Program data: <base64>` line, interleaved with the
 * invoke/log/success lines of this and other programs, so we scan for the
 * prefix and try to decode each payload. Payloads that are not this
 * program's events return null from `decodeEventBase64` and are skipped.
 */
export function decodeEventsFromLogs(logs: readonly string[]): DecodedEvent[] {
  const out: DecodedEvent[] = [];
  const PREFIX = "Program data: ";
  for (const line of logs) {
    if (!line.startsWith(PREFIX)) continue;
    const payload = line.slice(PREFIX.length);
    const event = decodeEventBase64(payload);
    if (event) out.push(event);
  }
  return out;
}

// ── Normalization ──────────────────────────────────────────────────────────

interface BnLike {
  toString(radix?: number): string;
}

function toBigInt(value: unknown, field: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(value);
  if (typeof value === "string") return BigInt(value);
  if (
    value !== null &&
    typeof value === "object" &&
    "toString" in value &&
    typeof (value as BnLike).toString === "function"
  ) {
    // bn.js BN: safe to stringify in base 10.
    return BigInt((value as BnLike).toString(10));
  }
  throw new Error(`Cannot coerce ${field} to bigint (got ${typeof value})`);
}

function toPubkey(value: unknown, field: string): PublicKey {
  if (value instanceof PublicKey) return value;
  if (typeof value === "string") return new PublicKey(value);
  throw new Error(`Cannot coerce ${field} to PublicKey (got ${typeof value})`);
}

function normalize(raw: RawDecoded): DecodedEvent | null {
  const d = raw.data;
  switch (raw.name) {
    case "KeyPurchased":
      return {
        kind: "KeyPurchased",
        player: toPubkey(d.player, "KeyPurchased.player"),
        round: toBigInt(d.round, "KeyPurchased.round"),
        entryCount: toBigInt(d.entry_count, "KeyPurchased.entry_count"),
        potAmount: toBigInt(d.pot_amount, "KeyPurchased.pot_amount"),
        seedAmount: toBigInt(d.seed_amount, "KeyPurchased.seed_amount"),
        newDeadline: toBigInt(d.new_deadline, "KeyPurchased.new_deadline"),
        timerReset: toBigInt(d.timer_reset, "KeyPurchased.timer_reset"),
      };
    case "RoundStarted":
      return {
        kind: "RoundStarted",
        round: toBigInt(d.round, "RoundStarted.round"),
        startingPotAmount: toBigInt(
          d.starting_pot_amount,
          "RoundStarted.starting_pot_amount",
        ),
        seedVaultRemaining: toBigInt(
          d.seed_vault_remaining,
          "RoundStarted.seed_vault_remaining",
        ),
      };
    case "RoundWon":
      return {
        kind: "RoundWon",
        winner: toPubkey(d.winner, "RoundWon.winner"),
        round: toBigInt(d.round, "RoundWon.round"),
        winnerPayout: toBigInt(d.winner_payout, "RoundWon.winner_payout"),
        seedAmount: toBigInt(d.seed_amount, "RoundWon.seed_amount"),
        totalEntries: toBigInt(d.total_entries, "RoundWon.total_entries"),
        finalPot: toBigInt(d.final_pot, "RoundWon.final_pot"),
        seedCut: toBigInt(d.seed_cut, "RoundWon.seed_cut"),
        burnCut: toBigInt(d.burn_cut, "RoundWon.burn_cut"),
      };
    case "HeldTimePoolPaid":
      return {
        kind: "HeldTimePoolPaid",
        round: toBigInt(d.round, "HeldTimePoolPaid.round"),
        player: toPubkey(d.player, "HeldTimePoolPaid.player"),
        recipientAta: toPubkey(d.recipient_ata, "HeldTimePoolPaid.recipient_ata"),
        amount: toBigInt(d.amount, "HeldTimePoolPaid.amount"),
        heldSeconds: toBigInt(d.held_seconds, "HeldTimePoolPaid.held_seconds"),
      };
    default:
      return null;
  }
}
