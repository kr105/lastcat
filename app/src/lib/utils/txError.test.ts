import { describe, it, expect } from 'vitest';
import { translateTxError } from './txError';
import { PreflightError } from '$lib/solana/preflightTypes';

describe('translateTxError + PreflightError', () => {
	it('maps INSUFFICIENT_SOL', () => {
		const t = translateTxError(new PreflightError('INSUFFICIENT_SOL'));
		expect(t.userCancelled).toBe(false);
		expect(t.message).toMatch(/SOL/i);
	});
	it('maps INSUFFICIENT_TOKENS', () => {
		expect(translateTxError(new PreflightError('INSUFFICIENT_TOKENS')).message).toMatch(/\$CATCOIN/);
	});
	it('maps WALLET_CHANGED', () => {
		expect(translateTxError(new PreflightError('WALLET_CHANGED')).message).toMatch(/wallet account changed/i);
	});
	it('maps NOT_CONNECTED', () => {
		expect(translateTxError(new PreflightError('NOT_CONNECTED')).message).toMatch(/connect/i);
	});
	it('still passes through a plain rejection as userCancelled', () => {
		expect(translateTxError(new Error('User rejected the request')).userCancelled).toBe(true);
	});
});
