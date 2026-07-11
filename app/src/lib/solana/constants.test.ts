import { describe, it, expect } from 'vitest';
import { PublicKey } from '@solana/web3.js';
import { Buffer } from 'buffer';
import { ENTRY_FEE_RAW, MIN_SOL_LAMPORTS, DECIMALS, findGameStatePDA, findRoundStatsPDA, PROGRAM_ID } from './constants';

describe('shared constants', () => {
	it('ENTRY_FEE_RAW is 1000 tokens in raw units', () => {
		expect(ENTRY_FEE_RAW).toBe(1000 * 10 ** DECIMALS);
		expect(ENTRY_FEE_RAW).toBe(1_000_000_000);
	});

	it('MIN_SOL_LAMPORTS is 0.001 SOL', () => {
		expect(MIN_SOL_LAMPORTS).toBe(1_000_000);
	});
});

describe('findRoundStatsPDA', () => {
	it('derives [b"round_stats", game_state] under the program id', () => {
		const [gameState] = findGameStatePDA();
		const [expected] = PublicKey.findProgramAddressSync(
			[Buffer.from('round_stats'), gameState.toBuffer()],
			PROGRAM_ID
		);
		const [actual] = findRoundStatsPDA(gameState);
		expect(actual.toBase58()).toBe(expected.toBase58());
	});
});
