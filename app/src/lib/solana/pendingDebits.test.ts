import { describe, it, expect, beforeEach } from 'vitest';
import {
	addPendingDebit,
	pendingTokenDebitRaw,
	pendingSignatures,
	clearAllPendingDebits,
	reconcilePendingDebits
} from './pendingDebits';

const P = 'PlayerAAA';
const Q = 'PlayerBBB';

beforeEach(() => clearAllPendingDebits());

describe('pending-debit ledger', () => {
	it('records a debit for a player', () => {
		addPendingDebit(P, 'sig1', 1000, 0);
		expect(pendingTokenDebitRaw(P)).toBe(1000);
	});

	it('is idempotent per signature', () => {
		addPendingDebit(P, 'sig1', 1000, 0);
		addPendingDebit(P, 'sig1', 1000, 5);
		expect(pendingTokenDebitRaw(P)).toBe(1000);
	});

	it('sums distinct signatures for the same player', () => {
		addPendingDebit(P, 'sig1', 1000, 0);
		addPendingDebit(P, 'sig2', 1000, 0);
		expect(pendingTokenDebitRaw(P)).toBe(2000);
	});

	it('keeps players separate', () => {
		addPendingDebit(P, 'sig1', 1000, 0);
		expect(pendingTokenDebitRaw(Q)).toBe(0);
	});

	it('exposes pending signatures', () => {
		addPendingDebit(P, 'sig1', 1000, 0);
		addPendingDebit(P, 'sig2', 1000, 0);
		expect(pendingSignatures().sort()).toEqual(['sig1', 'sig2']);
	});

	it('clears a confirmed debit', () => {
		addPendingDebit(P, 'sig1', 1000, 0);
		reconcilePendingDebits({ sig1: 'confirmed' }, 1000, 90_000);
		expect(pendingTokenDebitRaw(P)).toBe(0);
	});

	it('clears a failed debit', () => {
		addPendingDebit(P, 'sig1', 1000, 0);
		reconcilePendingDebits({ sig1: 'failed' }, 1000, 90_000);
		expect(pendingTokenDebitRaw(P)).toBe(0);
	});

	it('keeps a still-pending debit within the TTL', () => {
		addPendingDebit(P, 'sig1', 1000, 0);
		reconcilePendingDebits({ sig1: 'pending' }, 1000, 90_000);
		expect(pendingTokenDebitRaw(P)).toBe(1000);
	});

	it('clears a stuck-pending debit past the TTL safety cap', () => {
		addPendingDebit(P, 'sig1', 1000, 0);
		reconcilePendingDebits({ sig1: 'pending' }, 90_001, 90_000);
		expect(pendingTokenDebitRaw(P)).toBe(0);
	});

	it('clearAllPendingDebits empties the ledger', () => {
		addPendingDebit(P, 'sig1', 1000, 0);
		clearAllPendingDebits();
		expect(pendingTokenDebitRaw(P)).toBe(0);
		expect(pendingSignatures()).toEqual([]);
	});
});
