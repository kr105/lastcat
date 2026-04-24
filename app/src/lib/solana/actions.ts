/**
 * Hand-rolled transaction builders for the user-driven actions the
 * frontend exposes.
 *
 * The frontend deliberately bundles only the user-permissible
 * instructions — `enter_round` is the only one wired today. Everything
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
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import {
	PROGRAM_ID,
	TOKEN_MINT,
	TOKEN_PROGRAM_ID,
	findGameStatePDA,
	findVaultPDA
} from './constants';
import { getConnection } from './connection';
import { walletStore } from '$lib/stores/wallet';

// ── Discriminators (from target/idl/last_cat_standing.json) ────────────────

const ENTER_ROUND_DISCRIMINATOR = Buffer.from([
	166, 162, 71, 230, 92, 51, 37, 43
]);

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
 *   6. token_program        (Token-2022)
 *
 * The instruction takes no data args, so the payload is just the
 * 8-byte discriminator.
 */
export async function sendEnterRound(player: PublicKey): Promise<string> {
	const conn = getConnection();
	const [gameStatePDA] = findGameStatePDA();
	const [vaultPDA] = findVaultPDA(gameStatePDA);
	// Token-2022 ATAs derive from the 2022 program, not the classic one.
	// Pass the programId explicitly so the address matches what the mint
	// actually accepts.
	const playerAta = getAssociatedTokenAddressSync(
		TOKEN_MINT,
		player,
		false,
		TOKEN_PROGRAM_ID
	);

	const ix = new TransactionInstruction({
		programId: PROGRAM_ID,
		keys: [
			{ pubkey: player, isSigner: true, isWritable: true },
			{ pubkey: gameStatePDA, isSigner: false, isWritable: true },
			{ pubkey: TOKEN_MINT, isSigner: false, isWritable: false },
			{ pubkey: playerAta, isSigner: false, isWritable: true },
			{ pubkey: vaultPDA, isSigner: false, isWritable: true },
			{ pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false }
		],
		data: ENTER_ROUND_DISCRIMINATOR
	});

	const tx = new Transaction().add(ix);
	tx.feePayer = player;
	const { blockhash } = await conn.getLatestBlockhash('confirmed');
	tx.recentBlockhash = blockhash;

	// The wallet adapter handles signing + broadcasting in one call.
	// We don't await confirmation here — the live `onAccountChange`
	// subscription will surface the new state as soon as the program
	// commits, so the UI updates with the same path as any other entry.
	return walletStore.signAndSendTransaction(tx);
}
