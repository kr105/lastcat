import { describe, it, expect } from 'vitest';
import { ENTRY_FEE_RAW, MIN_SOL_LAMPORTS, DECIMALS } from './constants';

describe('shared constants', () => {
	it('ENTRY_FEE_RAW is 1000 tokens in raw units', () => {
		expect(ENTRY_FEE_RAW).toBe(1000 * 10 ** DECIMALS);
		expect(ENTRY_FEE_RAW).toBe(1_000_000_000);
	});

	it('MIN_SOL_LAMPORTS is 0.001 SOL', () => {
		expect(MIN_SOL_LAMPORTS).toBe(1_000_000);
	});
});
