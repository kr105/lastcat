/**
 * Pure pre-flight decision logic. This module is a LEAF: it imports only
 * @solana/web3.js and ./constants. It must never import a store or
 * preflight.ts/walletRefresh.ts: keeping it leaf-only is what prevents an
 * ESM import cycle through wallet.ts (which needs the fee-payer assert).
 */

import { PublicKey, type Transaction, type VersionedTransaction } from '@solana/web3.js';
import { ENTRY_FEE_RAW, MIN_SOL_LAMPORTS } from './constants';

export type PreflightCode =
	| 'NOT_CONNECTED'
	| 'WALLET_CHANGED'
	| 'INSUFFICIENT_SOL'
	| 'INSUFFICIENT_TOKENS';

export class PreflightError extends Error {
	constructor(public code: PreflightCode, message?: string) {
		super(message ?? code);
		this.name = 'PreflightError';
	}
}

/** Compare the connected account to the account a tx was built for. */
export function sameWallet(activePk: PublicKey | null, player: PublicKey): PreflightCode | null {
	if (!activePk) return 'NOT_CONNECTED';
	if (!activePk.equals(player)) return 'WALLET_CHANGED';
	return null;
}

/** Fee payer for legacy (`feePayer`) and versioned (`staticAccountKeys[0]`) txs. */
export function getTransactionFeePayer(tx: Transaction | VersionedTransaction): PublicKey | null {
	if ('version' in tx) {
		return (tx as VersionedTransaction).message.staticAccountKeys[0] ?? null;
	}
	return (tx as Transaction).feePayer ?? null;
}

/**
 * Last-line defense at the true signing chokepoint: refuse to hand the wallet
 * a transaction whose fee payer is not the currently-active account.
 */
export function assertTransactionFeePayerMatchesActive(
	tx: Transaction | VersionedTransaction,
	activePk: PublicKey | null
): void {
	if (!activePk) throw new PreflightError('NOT_CONNECTED');
	const fp = getTransactionFeePayer(tx);
	if (!fp || !fp.equals(activePk)) throw new PreflightError('WALLET_CHANGED');
}

/**
 * Pure decision over warm balances. Token balance has the just-submitted
 * (but not-yet-confirmed) entries subtracted via `pendingTokenRaw`; SOL does
 * not, because its threshold sits ~200x above the real fee (see constants.ts).
 */
export function evaluatePreflight(input: {
	activePk: PublicKey | null;
	player: PublicKey;
	lamports: number;
	tokenRaw: number;
	pendingTokenRaw: number;
}): PreflightCode | null {
	const wallet = sameWallet(input.activePk, input.player);
	if (wallet) return wallet;
	if (input.lamports < MIN_SOL_LAMPORTS) return 'INSUFFICIENT_SOL';
	if (input.tokenRaw - input.pendingTokenRaw < ENTRY_FEE_RAW) return 'INSUFFICIENT_TOKENS';
	return null;
}
