/**
 * Anchor event decoder for the last-cat-standing program.
 *
 * The IDL is frozen locally at ./idl.json, copied from
 * target/idl/last_cat_standing.json during `npm run sync-idl`. Freezing
 * means the Docker image does not need the Anchor build artifacts at
 * runtime, and the deployed indexer is pinned to the IDL shape it was
 * built against.
 *
 * Three event types are emitted by the program:
 *   - KeyPurchased: every successful enter_round
 *   - RoundStarted: every successful start_round
 *   - RoundWon:     every successful claim_pot
 *
 * Anchor encodes events as base64-encoded payloads inside a log line of
 * the form `Program data: <base64>`. Each payload is an 8-byte
 * discriminator followed by the borsh-serialized struct. The BorshEventCoder
 * takes care of matching the discriminator and decoding into the struct.
 */

import { BorshEventCoder, Idl } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import idlJson from "./idl.json" with { type: "json" };

// ── IDL ────────────────────────────────────────────────────────────────────

// The imported JSON is `any`-shaped; cast once at the boundary.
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
  seedAmount: bigint;
  totalEntries: bigint;
  finalPot: bigint;
  seedCut: bigint;
  burnCut: bigint;
}

export type DecodedEvent =
  | KeyPurchasedEvent
  | RoundStartedEvent
  | RoundWonEvent;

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
 * example logs emitted by CPIs to token/ATA programs, or non-event
 * `Program data:` lines from unrelated programs.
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
 * Decode every KeyPurchased/RoundStarted/RoundWon event from a
 * transaction's log messages, in emission order.
 *
 * Anchor events land in the logs as two consecutive lines:
 *     Program <id> invoke [...]
 *     Program data: <base64>
 *     ...
 * so we just scan for the `Program data:` prefix and try to decode each
 * payload. Unknown payloads (other programs' events) return null from
 * `decodeEventBase64` and are silently skipped.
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
  switch (raw.name) {
    case "KeyPurchased": {
      const d = raw.data;
      return {
        kind: "KeyPurchased",
        player: toPubkey(d.player, "KeyPurchased.player"),
        round: toBigInt(d.round, "KeyPurchased.round"),
        entryCount: toBigInt(d.entryCount ?? d.entry_count, "KeyPurchased.entryCount"),
        potAmount: toBigInt(d.potAmount ?? d.pot_amount, "KeyPurchased.potAmount"),
        seedAmount: toBigInt(d.seedAmount ?? d.seed_amount, "KeyPurchased.seedAmount"),
        newDeadline: toBigInt(d.newDeadline ?? d.new_deadline, "KeyPurchased.newDeadline"),
        timerReset: toBigInt(d.timerReset ?? d.timer_reset, "KeyPurchased.timerReset"),
      };
    }
    case "RoundStarted": {
      const d = raw.data;
      return {
        kind: "RoundStarted",
        round: toBigInt(d.round, "RoundStarted.round"),
        startingPotAmount: toBigInt(
          d.startingPotAmount ?? d.starting_pot_amount,
          "RoundStarted.startingPotAmount",
        ),
        seedVaultRemaining: toBigInt(
          d.seedVaultRemaining ?? d.seed_vault_remaining,
          "RoundStarted.seedVaultRemaining",
        ),
      };
    }
    case "RoundWon": {
      const d = raw.data;
      const winnerPayout = toBigInt(
        d.winnerPayout ?? d.winner_payout,
        "RoundWon.winnerPayout",
      );
      const seedAmount = toBigInt(
        d.seedAmount ?? d.seed_amount,
        "RoundWon.seedAmount",
      );
      return {
        kind: "RoundWon",
        winner: toPubkey(d.winner, "RoundWon.winner"),
        round: toBigInt(d.round, "RoundWon.round"),
        winnerPayout,
        seedAmount,
        totalEntries: toBigInt(
          d.totalEntries ?? d.total_entries,
          "RoundWon.totalEntries",
        ),
        // finalPot/seedCut/burnCut are the trailing RoundWon fields. If
        // the event is decoded through an IDL that lacks them, fall back
        // to values derived from the other fields; otherwise use the
        // exact on-chain value.
        finalPot:
          d.finalPot !== undefined || d.final_pot !== undefined
            ? toBigInt(d.finalPot ?? d.final_pot, "RoundWon.finalPot")
            : winnerPayout + seedAmount,
        seedCut:
          d.seedCut !== undefined || d.seed_cut !== undefined
            ? toBigInt(d.seedCut ?? d.seed_cut, "RoundWon.seedCut")
            : seedAmount,
        burnCut:
          d.burnCut !== undefined || d.burn_cut !== undefined
            ? toBigInt(d.burnCut ?? d.burn_cut, "RoundWon.burnCut")
            : 0n,
      };
    }
    default:
      return null;
  }
}
