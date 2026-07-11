import { describe, it, expect } from 'vitest';
import { PublicKey } from '@solana/web3.js';
import { Buffer } from 'buffer';
import { decodeRoundStats } from './coder';

const DISC = [67, 46, 30, 152, 4, 237, 111, 193];

function pk(firstByte: number): PublicKey {
	const b = new Uint8Array(32);
	b[0] = firstByte;
	return new PublicKey(b);
}

function buildRoundStats(
	round: bigint,
	lastEntryTs: bigint,
	entries: { player: PublicKey; held: bigint }[],
	bump: number
): Buffer {
	const buf = Buffer.alloc(265);
	Buffer.from(DISC).copy(buf, 0);
	buf.writeBigUInt64LE(round, 8);
	buf.writeBigInt64LE(lastEntryTs, 16);
	let off = 24;
	for (let i = 0; i < 6; i++) {
		const e = entries[i];
		if (e) {
			Buffer.from(e.player.toBytes()).copy(buf, off);
			buf.writeBigUInt64LE(e.held, off + 32);
		}
		off += 40;
	}
	buf.writeUInt8(bump, 264);
	return buf;
}

describe('decodeRoundStats', () => {
	it('decodes round, lastEntryTs, top[6], bump in order', () => {
		const buf = buildRoundStats(
			18n,
			1_700_000_000n,
			[
				{ player: pk(9), held: 250n },
				{ player: pk(3), held: 120n }
			],
			255
		);
		const rs = decodeRoundStats(buf);
		expect(rs.round).toBe(18n);
		expect(rs.lastEntryTs).toBe(1_700_000_000n);
		expect(rs.top).toHaveLength(6);
		expect(rs.top[0].player.toBase58()).toBe(pk(9).toBase58());
		expect(rs.top[0].heldSeconds).toBe(250n);
		expect(rs.top[1].heldSeconds).toBe(120n);
		expect(rs.top[2].player.toBase58()).toBe(PublicKey.default.toBase58());
		expect(rs.top[2].heldSeconds).toBe(0n);
		expect(rs.bump).toBe(255);
	});

	it('throws on a discriminator mismatch', () => {
		const buf = buildRoundStats(1n, 0n, [], 254);
		buf[0] = 0; // corrupt the discriminator
		expect(() => decodeRoundStats(buf)).toThrow(/discriminator/i);
	});
});
