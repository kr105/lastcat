import { describe, it, expect } from 'vitest';
import { PublicKey, Transaction, TransactionInstruction } from '@solana/web3.js';
import {
	PreflightError,
	sameWallet,
	getTransactionFeePayer,
	assertTransactionFeePayerMatchesActive,
	evaluatePreflight
} from './preflightTypes';
import { ENTRY_FEE_RAW, MIN_SOL_LAMPORTS } from './constants';

const A = new PublicKey('11111111111111111111111111111112');
const B = new PublicKey('11111111111111111111111111111113');

function legacyTx(feePayer: PublicKey | undefined): Transaction {
	const tx = new Transaction();
	tx.add(new TransactionInstruction({ keys: [], programId: A, data: Buffer.from([]) }));
	if (feePayer) tx.feePayer = feePayer;
	return tx;
}

describe('sameWallet', () => {
	it('returns NOT_CONNECTED when no active key', () => {
		expect(sameWallet(null, A)).toBe('NOT_CONNECTED');
	});
	it('returns WALLET_CHANGED when active differs from player', () => {
		expect(sameWallet(B, A)).toBe('WALLET_CHANGED');
	});
	it('returns null when they match', () => {
		expect(sameWallet(A, A)).toBeNull();
	});
});

describe('getTransactionFeePayer', () => {
	it('reads the legacy feePayer', () => {
		expect(getTransactionFeePayer(legacyTx(A))?.equals(A)).toBe(true);
	});
	it('returns null when feePayer unset', () => {
		expect(getTransactionFeePayer(legacyTx(undefined))).toBeNull();
	});
});

describe('assertTransactionFeePayerMatchesActive', () => {
	it('throws NOT_CONNECTED when active is null', () => {
		expect(() => assertTransactionFeePayerMatchesActive(legacyTx(A), null))
			.toThrowError(expect.objectContaining({ code: 'NOT_CONNECTED' }));
	});
	it('throws WALLET_CHANGED when feePayer differs', () => {
		expect(() => assertTransactionFeePayerMatchesActive(legacyTx(B), A))
			.toThrowError(expect.objectContaining({ code: 'WALLET_CHANGED' }));
	});
	it('does not throw when feePayer matches active', () => {
		expect(() => assertTransactionFeePayerMatchesActive(legacyTx(A), A)).not.toThrow();
	});
});

describe('evaluatePreflight', () => {
	const base = { activePk: A, player: A, lamports: MIN_SOL_LAMPORTS, tokenRaw: ENTRY_FEE_RAW, pendingTokenRaw: 0 };
	it('passes (null) on the happy path', () => {
		expect(evaluatePreflight(base)).toBeNull();
	});
	it('NOT_CONNECTED when no active key', () => {
		expect(evaluatePreflight({ ...base, activePk: null })).toBe('NOT_CONNECTED');
	});
	it('WALLET_CHANGED when active differs', () => {
		expect(evaluatePreflight({ ...base, activePk: B })).toBe('WALLET_CHANGED');
	});
	it('INSUFFICIENT_SOL below the threshold', () => {
		expect(evaluatePreflight({ ...base, lamports: MIN_SOL_LAMPORTS - 1 })).toBe('INSUFFICIENT_SOL');
	});
	it('INSUFFICIENT_TOKENS below the entry fee', () => {
		expect(evaluatePreflight({ ...base, tokenRaw: ENTRY_FEE_RAW - 1 })).toBe('INSUFFICIENT_TOKENS');
	});
	it('subtracts pending debits from the token balance', () => {
		expect(evaluatePreflight({ ...base, tokenRaw: ENTRY_FEE_RAW, pendingTokenRaw: 1 })).toBe('INSUFFICIENT_TOKENS');
	});
	it('PreflightError carries its code', () => {
		expect(new PreflightError('INSUFFICIENT_SOL').code).toBe('INSUFFICIENT_SOL');
	});
});
