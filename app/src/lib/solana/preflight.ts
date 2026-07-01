/**
 * Pre-flight checks run at the top of sendEnterRound, before we build or sign.
 * Uses warm polled balances so the common case adds no RPC latency; only
 * refreshes a value when it is missing or older than the freshness window.
 * Throws a typed PreflightError that translateTxError maps to a clean toast.
 */

import { get } from 'svelte/store';
import { PublicKey } from '@solana/web3.js';
import { solBalanceStore } from '$lib/stores/solBalance';
import { balanceStore } from '$lib/stores/balance';
import { walletStore } from '$lib/stores/wallet';
import { evaluatePreflight, sameWallet, PreflightError } from './preflightTypes';
import { pendingTokenDebitRaw } from './pendingDebits';

const FRESHNESS_MS = 15_000;

function isStale(lastUpdated: number): boolean {
	return lastUpdated === 0 || Date.now() - lastUpdated > FRESHNESS_MS;
}

export async function preflightEnterRound(player: PublicKey): Promise<void> {
	const activePk = walletStore.getActivePublicKey();

	// Cheap, RPC-free same-wallet check first (also short-circuits before any
	// refresh when the wallet is wrong/disconnected).
	const walletCode = sameWallet(activePk, player);
	if (walletCode) throw new PreflightError(walletCode);

	// SOL: warm value, refresh only if stale/missing.
	let sol = get(solBalanceStore);
	if (isStale(sol.lastUpdated)) {
		await solBalanceStore.refresh();
		sol = get(solBalanceStore);
	}

	// Token: warm value, refresh only if stale/missing.
	let tok = get(balanceStore);
	if (isStale(tok.lastUpdated)) {
		await balanceStore.refresh();
		tok = get(balanceStore);
	}

	const code = evaluatePreflight({
		activePk,
		player,
		lamports: sol.lamports,
		tokenRaw: tok.rawAmount,
		pendingTokenRaw: pendingTokenDebitRaw(player.toBase58())
	});
	if (code) throw new PreflightError(code);
}
