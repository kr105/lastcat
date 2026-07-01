/**
 * Token-only pending-debit ledger. Pure LEAF module (no store/RPC imports)
 * so it is unit-testable and cycle-free.
 *
 * When the wallet returns a signature for an entry, we optimistically reserve
 * one entry fee against the submitting wallet so a second rapid entry can't
 * slip through on a stale warm balance before the debounced refresh observes
 * the first debit. Each debit clears once its signature reaches a terminal
 * status on chain, or after a TTL safety cap if it never lands.
 *
 * `now` is injected (not read from Date.now) so reconciliation is deterministic.
 */

export type SigOutcome = 'confirmed' | 'failed' | 'pending';

interface PendingDebit {
	player: string; // base58
	rawAmount: number;
	firstSeenAt: number;
}

// Keyed by transaction signature — the natural idempotency key.
const pending = new Map<string, PendingDebit>();

export function addPendingDebit(player: string, signature: string, rawAmount: number, now: number): void {
	if (pending.has(signature)) return; // idempotent: same submit, same sig
	pending.set(signature, { player, rawAmount, firstSeenAt: now });
}

export function pendingTokenDebitRaw(player: string): number {
	let sum = 0;
	for (const d of pending.values()) if (d.player === player) sum += d.rawAmount;
	return sum;
}

export function pendingSignatures(): string[] {
	return [...pending.keys()];
}

export function clearAllPendingDebits(): void {
	pending.clear();
}

/**
 * Drop debits whose signature reached a terminal status (confirmed = landed,
 * the refreshed balance already reflects it; failed = never spent the fee), or
 * whose signature is stuck `pending` past the TTL safety cap (a dropped tx must
 * not block the user forever).
 */
export function reconcilePendingDebits(
	outcomes: Record<string, SigOutcome>,
	now: number,
	ttlMs: number
): void {
	for (const [sig, debit] of pending) {
		const outcome = outcomes[sig] ?? 'pending';
		if (outcome === 'confirmed' || outcome === 'failed') {
			pending.delete(sig);
		} else if (now - debit.firstSeenAt > ttlMs) {
			pending.delete(sig);
		}
	}
}
