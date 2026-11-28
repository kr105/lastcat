/**
 * Translate raw Solana / Anchor / wallet error objects into short,
 * user-facing messages.
 *
 * The errors surfaced by Phantom / Solflare after a failed send are a
 * messy concatenation of:
 *   - The wallet's own wrapper ("Failed to send transaction: ...")
 *   - Solana RPC's JSON-RPC error (including simulation logs)
 *   - The program's Anchor error code + message
 *   - The SPL Token program's custom error code on transfer failure
 *
 * Rather than parse the JSON shape (which differs per wallet), we
 * string-match the handful of failure modes the user can realistically
 * hit from `enter_round`. Anything we don't recognize falls through to
 * the raw message so we never silently hide a real bug.
 */

import { PreflightError, type PreflightCode } from '$lib/solana/preflightTypes';

const PREFLIGHT_MESSAGES: Record<PreflightCode, string> = {
	NOT_CONNECTED: 'Connect your wallet to enter.',
	WALLET_CHANGED: 'Your wallet account changed. Reconnect or try again.',
	INSUFFICIENT_SOL: "You don't have enough SOL to cover the network fee.",
	INSUFFICIENT_TOKENS: "You don't have enough $CATCOIN to enter. Get more and try again."
};

export interface TranslatedTxError {
	/** Short message suitable for a toast. */
	message: string;
	/** True when the "error" was just the user dismissing the wallet popup. */
	userCancelled: boolean;
}

/**
 * Not enough SOL for the fee or for the account to stay rent-exempt.
 * Checked before the token test below, because "insufficient funds for
 * fee/rent" would otherwise match the Token program's "insufficient funds".
 */
function looksLikeInsufficientSol(msg: string): boolean {
	return /insufficient lamports|insufficient funds for (fee|rent)/i.test(msg);
}

/**
 * SPL Token program's InsufficientFunds error is raised as a
 * "custom program error: 0x1" with the Token program being the failing
 * instruction. Both phrasings (hex code + plain text) are checked since
 * different wallets format the same underlying failure differently.
 */
function looksLikeInsufficientTokens(msg: string): boolean {
	// Plain-text form from the Token program's simulation logs
	if (/insufficient funds/i.test(msg)) return true;
	// Hex form: "custom program error: 0x1". The trailing word boundary
	// stops us from matching 0x10, 0x11, etc.
	if (/custom program error:\s*0x1\b/i.test(msg)) return true;
	return false;
}

export function translateTxError(err: unknown): TranslatedTxError {
	// Our own pre-flight failures carry a code: map them directly, no string
	// matching needed.
	if (err instanceof PreflightError) {
		return { message: PREFLIGHT_MESSAGES[err.code], userCancelled: false };
	}

	const msg = err instanceof Error ? err.message : String(err);

	// User dismissed Phantom's confirm popup. Not an error worth a toast.
	if (/reject|denied|approved by user/i.test(msg)) {
		return { message: '', userCancelled: true };
	}

	if (looksLikeInsufficientSol(msg)) {
		return { message: PREFLIGHT_MESSAGES.INSUFFICIENT_SOL, userCancelled: false };
	}

	if (looksLikeInsufficientTokens(msg)) {
		return { message: PREFLIGHT_MESSAGES.INSUFFICIENT_TOKENS, userCancelled: false };
	}

	// Anchor errors from the game program. Match on the variant name
	// (Anchor logs "Error Code: RoundExpired" in the program logs that
	// Phantom bubbles up) so we don't depend on the numerical error code
	// shifting if the enum is ever reordered.
	if (/RoundExpired/i.test(msg)) {
		return {
			message: 'This round just ended. Waiting for the next one to start.',
			userCancelled: false,
		};
	}
	if (/RoundNotActive/i.test(msg)) {
		return {
			message: 'No active round right now. The next one will start shortly.',
			userCancelled: false,
		};
	}

	// Blockhash expired mid-send; usually transient RPC congestion.
	if (/blockhash|block height exceeded/i.test(msg)) {
		return {
			message: 'Network was busy. Try again.',
			userCancelled: false,
		};
	}

	// Unknown failure: surface the raw message so we can debug.
	return { message: `Entry failed: ${msg}`, userCancelled: false };
}
