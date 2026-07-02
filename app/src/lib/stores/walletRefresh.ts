/**
 * Post-entry wallet refresh. Trailing-edge debounce (the timer resets if
 * another entry arrives within the window), so rapid stacked entries coalesce
 * into one refresh. First reconcile submitted signatures with the chain, then
 * refresh SOL + token balances. Refresh after reconcile so the balance read is
 * guaranteed to be at-or-after any confirmation we just observed — clearing a
 * pending debit and then reading a still-stale pre-entry balance would briefly
 * reopen the double-submit hole the debit exists to close.
 */

import { PublicKey } from '@solana/web3.js';
import { getConnection } from '$lib/solana/connection';
import { ENTRY_FEE_RAW } from '$lib/solana/constants';
import { solBalanceStore } from './solBalance';
import { balanceStore } from './balance';
import {
	addPendingDebit,
	pendingSignatures,
	reconcilePendingDebits,
	type SigOutcome
} from '$lib/solana/pendingDebits';

const DEBOUNCE_MS = 5_000;
// Beyond blockhash validity: a signature still unresolved past this can never
// land, so we stop reserving its fee and let the next pre-flight re-check.
const PENDING_TTL_MS = 90_000;

let timer: ReturnType<typeof setTimeout> | null = null;

/** Reserve one entry fee against the submitting wallet (idempotent by sig). */
export function recordPendingEntryDebit(player: PublicKey, signature: string): void {
	addPendingDebit(player.toBase58(), signature, ENTRY_FEE_RAW, Date.now());
}

/** (Re)arm the trailing-debounce refresh. */
export function scheduleWalletRefresh(): void {
	if (timer) clearTimeout(timer);
	timer = setTimeout(() => {
		timer = null;
		void runRefresh();
	}, DEBOUNCE_MS);
}

async function runRefresh(): Promise<void> {
	try {
		const sigs = pendingSignatures();
		const outcomes: Record<string, SigOutcome> = {};
		if (sigs.length > 0) {
			try {
				const conn = getConnection();
				const { value } = await conn.getSignatureStatuses(sigs, { searchTransactionHistory: true });
				sigs.forEach((sig, i) => {
					const st = value[i];
					if (!st) {
						outcomes[sig] = 'pending';
					} else if (st.err) {
						outcomes[sig] = 'failed';
					} else if (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized') {
						outcomes[sig] = 'confirmed';
					} else {
						outcomes[sig] = 'pending';
					}
				});
			} catch {
				// RPC hiccup: treat all as still-pending; the TTL safety cap and the next
				// scheduled refresh will resolve them.
				sigs.forEach((sig) => (outcomes[sig] = 'pending'));
			}

			reconcilePendingDebits(outcomes, Date.now(), PENDING_TTL_MS);
		}

		// Refresh after reconciliation so if any confirmed debit was cleared, the
		// store reads the post-landing balance before the next pre-flight check.
		await Promise.allSettled([solBalanceStore.refresh(), balanceStore.refresh()]);

		// If anything is still pending, re-arm so we keep checking until it resolves
		// (confirmed/failed) or the TTL clears it.
		if (pendingSignatures().length > 0) scheduleWalletRefresh();
	} catch (err) {
		console.error('walletRefresh runRefresh failed:', err);
	}
}
