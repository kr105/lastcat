/**
 * Hand-rolled transaction builders for the user-driven actions the
 * frontend exposes.
 *
 * The frontend deliberately bundles only the user-permissible
 * instructions. `enter_round` is the only one wired today. Everything
 * operator-gated (claim_pot, start_round, rotate_operators) lives in
 * the off-chain bot cranker and is never built or signed here. See
 * memory feedback_settlement_bot_only for the rationale.
 *
 * Why hand-rolled instead of @coral-xyz/anchor's Program client?
 *   - Anchor's Program client requires loading the full IDL JSON into
 *     the bundle (~30 KB). We already pay for the runtime decoder in
 *     coder.ts; this matches that style.
 *   - Avoiding the AnchorProvider/Wallet adapter wiring keeps the path
 *     wallet-adapter → Transaction → injected `signAndSendTransaction`
 *     completely linear, which is easier to reason about than the
 *     Provider abstraction.
 *
 * Anchor instruction discriminators are taken straight from
 * `target/idl/last_cat_standing.json`. They are stable across IDL
 * regenerations as long as the instruction names don't change.
 */

import {
	PublicKey,
	Transaction,
	TransactionInstruction
} from '@solana/web3.js';
import { Buffer } from 'buffer';
import {
	PROGRAM_ID,
	TOKEN_MINT,
	findGameStatePDA,
	findVaultPDA
} from './constants';
import { getConnection } from './connection';
import { walletStore } from '$lib/stores/wallet';
import { preflightEnterRound } from './preflight';
import { recordPendingEntryDebit, scheduleWalletRefresh } from '$lib/stores/walletRefresh';

// ── Discriminators (from target/idl/last_cat_standing.json) ────────────────

const ENTER_ROUND_DISCRIMINATOR = Buffer.from([
	166, 162, 71, 230, 92, 51, 37, 43
]);

// ── Token program detection ────────────────────────────────────────────────

const TOKEN_PROGRAM_ID_CLASSIC = new PublicKey(
	'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
);
const TOKEN_PROGRAM_ID_2022 = new PublicKey(
	'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
);
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
	'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'
);

function getAssociatedTokenAddress(
	mint: PublicKey,
	owner: PublicKey,
	tokenProgramId: PublicKey
): PublicKey {
	const [ata] = PublicKey.findProgramAddressSync(
		[owner.toBuffer(), tokenProgramId.toBuffer(), mint.toBuffer()],
		ASSOCIATED_TOKEN_PROGRAM_ID
	);
	return ata;
}

// Cache across the session. The mint never switches at runtime; a
// single lookup is enough for the whole tab lifetime.
let cachedTokenProgramId: PublicKey | null = null;

async function resolveTokenProgramId(): Promise<PublicKey> {
	if (cachedTokenProgramId) return cachedTokenProgramId;
	const conn = getConnection();
	const info = await conn.getAccountInfo(TOKEN_MINT);
	if (!info) {
		throw new Error(`Token mint ${TOKEN_MINT.toBase58()} not found on chain`);
	}
	if (info.owner.equals(TOKEN_PROGRAM_ID_CLASSIC)) {
		cachedTokenProgramId = TOKEN_PROGRAM_ID_CLASSIC;
	} else if (info.owner.equals(TOKEN_PROGRAM_ID_2022)) {
		cachedTokenProgramId = TOKEN_PROGRAM_ID_2022;
	} else {
		throw new Error(
			`Token mint owned by unexpected program ${info.owner.toBase58()}`
		);
	}
	return cachedTokenProgramId;
}

// ── enter_round ────────────────────────────────────────────────────────────

/**
 * Build, sign, and send an `enter_round` transaction from the
 * currently connected wallet.
 *
 * Account order matches `EnterRound<'info>` in
 * programs/last-cat-standing/src/lib.rs:
 *   1. player               (signer, mut)
 *   2. game_state           (mut, PDA)
 *   3. token_mint           (required by transfer_checked)
 *   4. player_token_account (mut, ATA of player)
 *   5. vault                (mut, PDA token account)
 *   6. round_stats          (mut, PDA)
 *   7. token_program        (classic or Token-2022, whichever owns the mint)
 *
 * The instruction takes no data args, so the payload is just the
 * 8-byte discriminator.
 */
export async function sendEnterRound(player: PublicKey): Promise<string> {
	// Pre-flight: same wallet + enough SOL for fees + enough $CATCOIN, using
	// warm balances. Throws PreflightError (mapped to a clean toast) instead of
	// letting the wallet surface a scary simulation-failure popup.
	await preflightEnterRound(player);

	const conn = getConnection();
	const [gameStatePDA] = findGameStatePDA();
	const [vaultPDA] = findVaultPDA(gameStatePDA);
	const [roundStatsPDA] = PublicKey.findProgramAddressSync(
		[Buffer.from('round_stats'), gameStatePDA.toBuffer()],
		PROGRAM_ID
	);
	// ATA derivation includes the token program id in its seeds, so
	// token-classic and Token-2022 ATAs live at different addresses for
	// the same (mint, owner). We pick whichever program actually owns
	// the mint so the derived address matches reality.
	const tokenProgramId = await resolveTokenProgramId();
	const playerAta = getAssociatedTokenAddress(
		TOKEN_MINT,
		player,
		tokenProgramId
	);

	const ix = new TransactionInstruction({
		programId: PROGRAM_ID,
		keys: [
			{ pubkey: player, isSigner: true, isWritable: true },
			{ pubkey: gameStatePDA, isSigner: false, isWritable: true },
			{ pubkey: TOKEN_MINT, isSigner: false, isWritable: false },
			{ pubkey: playerAta, isSigner: false, isWritable: true },
			{ pubkey: vaultPDA, isSigner: false, isWritable: true },
			{ pubkey: roundStatsPDA, isSigner: false, isWritable: true },
			{ pubkey: tokenProgramId, isSigner: false, isWritable: false }
		],
		data: ENTER_ROUND_DISCRIMINATOR
	});

	const tx = new Transaction().add(ix);
	tx.feePayer = player;
	const { blockhash } = await conn.getLatestBlockhash('confirmed');
	tx.recentBlockhash = blockhash;

	// The wallet adapter handles signing + broadcasting in one call.
	const sig = await walletStore.signAndSendTransaction(tx);
	// Optimistically reserve one entry fee against this wallet and kick the
	// debounced refresh; it reconciles once the signature confirms on chain.
	recordPendingEntryDebit(player, sig);
	scheduleWalletRefresh();
	return sig;
}
