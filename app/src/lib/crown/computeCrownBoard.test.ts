import { describe, it, expect } from 'vitest';
import { PublicKey } from '@solana/web3.js';
import { computeCrownBoard, type CrownInput } from './computeCrownBoard';
import type { DecodedHeldEntry, DecodedRoundStats } from '$lib/solana/coder';

function pk(firstByte: number): PublicKey {
	const b = new Uint8Array(32);
	b[0] = firstByte;
	return new PublicKey(b);
}

function top(entries: DecodedHeldEntry[]): DecodedHeldEntry[] {
	const out: DecodedHeldEntry[] = [];
	for (let i = 0; i < 6; i++) {
		out.push(entries[i] ?? { player: PublicKey.default, heldSeconds: 0n });
	}
	return out;
}

function rs(round: bigint, lastEntryTs: bigint, entries: DecodedHeldEntry[]): DecodedRoundStats {
	return { round, lastEntryTs, top: top(entries), bump: 255 };
}

const base: CrownInput = {
	roundStats: null,
	isActive: true,
	round: 18,
	lastBuyer: null,
	deadline: 0,
	potAmount: 0,
	nowSec: 1000
};

describe('computeCrownBoard freshness gate', () => {
	it('hidden when inactive', () => {
		const b = computeCrownBoard({ ...base, isActive: false, roundStats: rs(18n, 0n, []) });
		expect(b.visible).toBe(false);
	});
	it('hidden on round mismatch', () => {
		const b = computeCrownBoard({ ...base, round: 19, roundStats: rs(18n, 500n, []) });
		expect(b.visible).toBe(false);
	});
	it('hidden when roundStats is null', () => {
		expect(computeCrownBoard(base).visible).toBe(false);
	});
});

describe('computeCrownBoard king live segment guards', () => {
	it('suppresses the king row when last_entry_ts is 0 with no prior held (no ~54-year row)', () => {
		const b = computeCrownBoard({
			...base,
			lastBuyer: pk(5),
			roundStats: rs(18n, 0n, []),
			nowSec: 1_700_000_000
		});
		expect(b.visible).toBe(true);
		expect(b.rows.some((r) => r.isKing)).toBe(false);
		expect(b.rows).toHaveLength(0); // renders "waiting for the first cat"
	});
	it('shows the king from prior-reign held even when last_entry_ts is 0 (no live add)', () => {
		const b = computeCrownBoard({
			...base,
			lastBuyer: pk(5),
			roundStats: rs(18n, 0n, [{ player: pk(5), heldSeconds: 300n }]),
			nowSec: 1_700_000_000
		});
		expect(b.rows.find((r) => r.isKing)?.heldSeconds).toBe(300);
	});
	it('caps the king segment at the deadline', () => {
		const b = computeCrownBoard({
			...base,
			lastBuyer: pk(5),
			deadline: 150,
			nowSec: 200,
			roundStats: rs(18n, 100n, [])
		});
		const king = b.rows.find((r) => r.isKing);
		expect(king?.heldSeconds).toBe(50); // min(200,150) - 100
	});
	it('uses now when there is no deadline yet', () => {
		const b = computeCrownBoard({
			...base,
			lastBuyer: pk(5),
			deadline: 0,
			nowSec: 200,
			roundStats: rs(18n, 100n, [])
		});
		expect(b.rows.find((r) => r.isKing)?.heldSeconds).toBe(100);
	});
});

describe('computeCrownBoard pool projection', () => {
	it('excludes the king from the pool and shows a null share', () => {
		// king = pk(5) also has a finalized prior-reign entry; still excluded.
		const b = computeCrownBoard({
			...base,
			lastBuyer: pk(5),
			deadline: 0,
			nowSec: 100,
			potAmount: 1000,
			roundStats: rs(18n, 90n, [
				{ player: pk(5), heldSeconds: 500n },
				{ player: pk(2), heldSeconds: 300n },
				{ player: pk(3), heldSeconds: 100n }
			])
		});
		const king = b.rows.find((r) => r.isKing);
		expect(king?.projectedShare).toBeNull();
		const eligible = b.rows.filter((r) => !r.isKing);
		// pool = 20% of 1000 = 200; denom = 300 + 100 = 400
		expect(eligible.find((r) => r.player === pk(2).toBase58())?.projectedShare).toBe(150);
		expect(eligible.find((r) => r.player === pk(3).toBase58())?.projectedShare).toBe(50);
	});
	it('resolves held ties by raw pubkey bytes ascending', () => {
		const b = computeCrownBoard({
			...base,
			lastBuyer: pk(9),
			deadline: 0,
			nowSec: 100,
			potAmount: 1000,
			roundStats: rs(18n, 100n, [
				{ player: pk(2), heldSeconds: 100n },
				{ player: pk(1), heldSeconds: 100n }
			])
		});
		const eligible = b.rows.filter((r) => !r.isKing);
		expect(eligible[0].player).toBe(pk(1).toBase58()); // lower bytes first
		expect(eligible[1].player).toBe(pk(2).toBase58());
	});
	it('never distributes more than the pool', () => {
		const b = computeCrownBoard({
			...base,
			lastBuyer: pk(9),
			deadline: 0,
			nowSec: 100,
			potAmount: 999_999,
			roundStats: rs(18n, 100n, [
				{ player: pk(1), heldSeconds: 7n },
				{ player: pk(2), heldSeconds: 11n },
				{ player: pk(3), heldSeconds: 13n }
			])
		});
		const pool = Math.floor((999_999 * 2000) / 10000);
		const sum = b.rows
			.filter((r) => !r.isKing)
			.reduce((s, r) => s + (r.projectedShare ?? 0), 0);
		expect(sum).toBeLessThanOrEqual(pool);
	});
	it('zero pot yields zero shares without dividing by zero', () => {
		const b = computeCrownBoard({
			...base,
			lastBuyer: pk(9),
			deadline: 0,
			nowSec: 100,
			potAmount: 0,
			roundStats: rs(18n, 100n, [{ player: pk(1), heldSeconds: 10n }])
		});
		expect(b.rows.filter((r) => !r.isKing)[0].projectedShare).toBe(0);
	});
	it('pays only the top-5 eligible; a 6th eligible holder is dropped', () => {
		const entries: DecodedHeldEntry[] = [
			{ player: pk(1), heldSeconds: 60n },
			{ player: pk(2), heldSeconds: 50n },
			{ player: pk(3), heldSeconds: 40n },
			{ player: pk(4), heldSeconds: 30n },
			{ player: pk(5), heldSeconds: 20n },
			{ player: pk(6), heldSeconds: 10n }
		];
		const b = computeCrownBoard({
			...base,
			lastBuyer: pk(9), // sniper king never in top[]
			deadline: 0,
			nowSec: 100,
			potAmount: 1000,
			roundStats: rs(18n, 100n, entries)
		});
		const eligible = b.rows.filter((r) => !r.isKing);
		expect(eligible).toHaveLength(5);
		expect(eligible.some((r) => r.player === pk(6).toBase58())).toBe(false);
		expect(b.hasChallengers).toBe(true);
	});
	it('fresh king with no challengers still renders the king row', () => {
		const b = computeCrownBoard({
			...base,
			lastBuyer: pk(5),
			deadline: 200,
			nowSec: 150,
			potAmount: 1000,
			roundStats: rs(18n, 100n, [])
		});
		expect(b.visible).toBe(true);
		expect(b.hasChallengers).toBe(false);
		expect(b.rows).toHaveLength(1);
		expect(b.rows[0].isKing).toBe(true);
	});
});
