/**
 * Hand-rolled Borsh decoders for the on-chain GameState and RoundStats
 * accounts and the three Anchor #[event] structs emitted by the program.
 *
 * Why hand-rolled instead of the Anchor IDL coder?
 *   - The full IDL is ~30KB and pulls in more Anchor surface than the
 *     frontend actually uses. Decoding a handful of small structs by hand
 *     keeps the frontend bundle tight.
 *   - The layout is fully determined by the #[derive(InitSpace)] in
 *     programs/last-cat-standing/src/lib.rs. If that file changes in a
 *     way that shifts the layout, this file has to be updated in the
 *     same commit. The discriminators below will detect any mismatch
 *     by failing fast at runtime.
 *
 * Canonical source of truth:
 *   programs/last-cat-standing/src/lib.rs (GameState, RoundStats,
 *   KeyPurchased, RoundStarted, RoundWon).
 */

import { PublicKey } from '@solana/web3.js';
import { Buffer } from 'buffer';

// ── Discriminators (from target/idl/last_cat_standing.json) ────────────────
// The account discriminator is a constant derived by Anchor at build
// time. Any IDL regeneration keeps it stable unless the struct name
// changes, so it's safe to hard-code here.

const GAME_STATE_DISCRIMINATOR = Uint8Array.from([
	144, 94, 208, 172, 248, 99, 134, 120
]);

const EVENT_DISCRIMINATORS = {
	KeyPurchased: Uint8Array.from([35, 110, 48, 77, 210, 4, 195, 28]),
	RoundStarted: Uint8Array.from([180, 209, 2, 244, 238, 48, 170, 120]),
	RoundWon: Uint8Array.from([64, 82, 81, 128, 166, 233, 113, 174])
} as const;

// ── Decoded shapes ─────────────────────────────────────────────────────────

export interface DecodedGameState {
	tokenMint: PublicKey;
	vault: PublicKey;
	seedVault: PublicKey;
	lastBuyer: PublicKey;
	operatorPrimary: PublicKey;
	operatorBackup: PublicKey;
	operatorTertiary: PublicKey;
	deadline: bigint;
	potAmount: bigint;
	seedAmount: bigint;
	entryCount: bigint;
	round: bigint;
	minBuy: bigint;
	isActive: boolean;
	bump: number;
	vaultBump: number;
	seedVaultBump: number;
}

export interface KeyPurchasedEvent {
	kind: 'KeyPurchased';
	player: PublicKey;
	round: bigint;
	entryCount: bigint;
	potAmount: bigint;
	seedAmount: bigint;
	newDeadline: bigint;
	timerReset: bigint;
}

export interface RoundStartedEvent {
	kind: 'RoundStarted';
	round: bigint;
	startingPotAmount: bigint;
	seedVaultRemaining: bigint;
}

export interface RoundWonEvent {
	kind: 'RoundWon';
	winner: PublicKey;
	round: bigint;
	winnerPayout: bigint;
	seedAmount: bigint;
	totalEntries: bigint;
	finalPot: bigint;
	seedCut: bigint;
	burnCut: bigint;
}

export type DecodedEvent = KeyPurchasedEvent | RoundStartedEvent | RoundWonEvent;

// ── Cursor-based buffer reader ─────────────────────────────────────────────

class Reader {
	private offset = 0;
	constructor(private readonly buf: Buffer) {}

	private need(n: number) {
		if (this.offset + n > this.buf.length) {
			throw new Error(
				`Buffer underrun at offset ${this.offset} (need ${n}, have ${
					this.buf.length - this.offset
				})`
			);
		}
	}

	pubkey(): PublicKey {
		this.need(32);
		const pk = new PublicKey(this.buf.subarray(this.offset, this.offset + 32));
		this.offset += 32;
		return pk;
	}

	u64(): bigint {
		this.need(8);
		const v = this.buf.readBigUInt64LE(this.offset);
		this.offset += 8;
		return v;
	}

	i64(): bigint {
		this.need(8);
		const v = this.buf.readBigInt64LE(this.offset);
		this.offset += 8;
		return v;
	}

	u8(): number {
		this.need(1);
		const v = this.buf.readUInt8(this.offset);
		this.offset += 1;
		return v;
	}

	bool(): boolean {
		return this.u8() !== 0;
	}

	skip(n: number) {
		this.need(n);
		this.offset += n;
	}

	remaining(): number {
		return this.buf.length - this.offset;
	}
}

// ── Discriminator helpers ──────────────────────────────────────────────────

function matchesDiscriminator(buf: Buffer, disc: Uint8Array): boolean {
	if (buf.length < 8) return false;
	for (let i = 0; i < 8; i++) {
		if (buf[i] !== disc[i]) return false;
	}
	return true;
}

// ── GameState decoder ──────────────────────────────────────────────────────

/**
 * Decode a `GameState` account buffer fetched via
 * `connection.getAccountInfo(pda)` or delivered by `onAccountChange`.
 *
 * Throws on a discriminator mismatch so callers see a loud runtime
 * error instead of silently operating on garbage.
 */
export function decodeGameState(data: Buffer): DecodedGameState {
	if (!matchesDiscriminator(data, GAME_STATE_DISCRIMINATOR)) {
		throw new Error('GameState discriminator mismatch. Wrong account?');
	}
	const body = data.subarray(8);
	const r = new Reader(body);

	return {
		tokenMint: r.pubkey(),
		vault: r.pubkey(),
		seedVault: r.pubkey(),
		lastBuyer: r.pubkey(),
		operatorPrimary: r.pubkey(),
		operatorBackup: r.pubkey(),
		operatorTertiary: r.pubkey(),
		deadline: r.i64(),
		potAmount: r.u64(),
		seedAmount: r.u64(),
		entryCount: r.u64(),
		round: r.u64(),
		minBuy: r.u64(),
		isActive: r.bool(),
		bump: r.u8(),
		vaultBump: r.u8(),
		seedVaultBump: r.u8()
	};
}

// ── RoundStats decoder ─────────────────────────────────────────────────────

const ROUND_STATS_DISCRIMINATOR = Uint8Array.from([
	67, 46, 30, 152, 4, 237, 111, 193
]);

export interface DecodedHeldEntry {
	player: PublicKey;
	heldSeconds: bigint;
}

export interface DecodedRoundStats {
	round: bigint;
	lastEntryTs: bigint;
	top: DecodedHeldEntry[]; // always length 6 (fixed on-chain array)
	bump: number;
}

/**
 * Decode a `RoundStats` account buffer. Throws on discriminator
 * mismatch so a wrong/foreign account fails loud instead of yielding
 * garbage held-time rows. Layout mirrors programs/last-cat-standing:
 * round u64, last_entry_ts i64, top [HeldEntry;6], bump u8.
 */
export function decodeRoundStats(data: Buffer): DecodedRoundStats {
	if (!matchesDiscriminator(data, ROUND_STATS_DISCRIMINATOR)) {
		throw new Error('RoundStats discriminator mismatch. Wrong account?');
	}
	const r = new Reader(data.subarray(8));
	const round = r.u64();
	const lastEntryTs = r.i64();
	const top: DecodedHeldEntry[] = [];
	for (let i = 0; i < 6; i++) {
		top.push({ player: r.pubkey(), heldSeconds: r.u64() });
	}
	const bump = r.u8();
	return { round, lastEntryTs, top, bump };
}

// ── Event decoder ──────────────────────────────────────────────────────────

function decodeKeyPurchased(body: Buffer): KeyPurchasedEvent {
	const r = new Reader(body);
	return {
		kind: 'KeyPurchased',
		player: r.pubkey(),
		round: r.u64(),
		entryCount: r.u64(),
		potAmount: r.u64(),
		seedAmount: r.u64(),
		newDeadline: r.i64(),
		timerReset: r.i64()
	};
}

function decodeRoundStarted(body: Buffer): RoundStartedEvent {
	const r = new Reader(body);
	return {
		kind: 'RoundStarted',
		round: r.u64(),
		startingPotAmount: r.u64(),
		seedVaultRemaining: r.u64()
	};
}

function decodeRoundWon(body: Buffer): RoundWonEvent {
	const r = new Reader(body);
	const winner = r.pubkey();
	const round = r.u64();
	const winnerPayout = r.u64();
	const seedAmount = r.u64();
	const totalEntries = r.u64();
	const hasExtendedFields = r.remaining() >= 16;
	const finalPot = hasExtendedFields ? r.u64() : winnerPayout + seedAmount;
	const seedCut = hasExtendedFields ? r.u64() : seedAmount;
	const burnCut = r.remaining() >= 8 ? r.u64() : 0n;

	return {
		kind: 'RoundWon',
		winner,
		round,
		winnerPayout,
		seedAmount,
		totalEntries,
		finalPot,
		seedCut,
		burnCut
	};
}

/**
 * Decode a single base64 event payload (the string that follows
 * "Program data: " in a log line). Returns null if the payload does
 * not match any known event.
 */
export function decodeEventBase64(base64: string): DecodedEvent | null {
	let buf: Buffer;
	try {
		buf = Buffer.from(base64, 'base64');
	} catch {
		return null;
	}
	if (buf.length < 8) return null;

	const body = buf.subarray(8);
	if (matchesDiscriminator(buf, EVENT_DISCRIMINATORS.KeyPurchased)) {
		try {
			return decodeKeyPurchased(body);
		} catch {
			return null;
		}
	}
	if (matchesDiscriminator(buf, EVENT_DISCRIMINATORS.RoundStarted)) {
		try {
			return decodeRoundStarted(body);
		} catch {
			return null;
		}
	}
	if (matchesDiscriminator(buf, EVENT_DISCRIMINATORS.RoundWon)) {
		try {
			return decodeRoundWon(body);
		} catch {
			return null;
		}
	}
	return null;
}

/**
 * Decode every KeyPurchased/RoundStarted/RoundWon event from a
 * transaction's log messages, in emission order.
 */
export function decodeEventsFromLogs(logs: readonly string[]): DecodedEvent[] {
	const out: DecodedEvent[] = [];
	const PREFIX = 'Program data: ';
	for (const line of logs) {
		if (!line.startsWith(PREFIX)) continue;
		const ev = decodeEventBase64(line.slice(PREFIX.length));
		if (ev) out.push(ev);
	}
	return out;
}
