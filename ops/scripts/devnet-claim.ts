/**
 * One-shot claim_pot crank for devnet.
 *
 * Stand-in for the production settlement bot. Calls `claim_pot` once
 * against the current GameState if the round is expired and still
 * marked active. No-ops cleanly otherwise.
 *
 * Run with:
 *   npx tsx ops/scripts/devnet-claim.ts
 */

import * as anchor from "@coral-xyz/anchor";
import { BN, Program } from "@coral-xyz/anchor";
import {
  type AccountMeta,
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "../../lib/token2022";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

/** One held-time board entry, matching the borsh-decoded `RoundStats.top` shape. */
interface HeldEntryLike {
  player: PublicKey;
  heldSeconds: BN;
}

/**
 * Canonical eligible-pool ordering. MUST match the on-chain `eligible_top5`
 * sort (programs/last-cat-standing/src/lib.rs) byte-for-byte: held DESC,
 * then pubkey BYTES ascending. Comparing `toBase58()` strings instead
 * diverges from the contract on ties -- base58's variable-length encoding
 * does not preserve byte order -- and the settlement tx reverts with
 * PoolRecipientMismatch. Mirrors backend/indexer/src/cranker.ts's
 * `compareHeldEntries` exactly (that copy is the reviewed reference; keep
 * the two in sync if the on-chain sort ever changes).
 */
function compareHeldEntries(a: HeldEntryLike, b: HeldEntryLike): number {
  return (
    b.heldSeconds.cmp(a.heldSeconds) ||
    Buffer.compare(a.player.toBuffer(), b.player.toBuffer())
  );
}

/**
 * Hand-built "CreateIdempotent" instruction for the associated-token-account
 * program (variant index 1 of `AssociatedTokenAccountInstruction`). Mirrors
 * the cranker's pool-recipient ATA pre-create step. Safe to send even when
 * the ATA already exists -- it's a no-op in that case.
 *
 * Accounts (per the SPL associated-token-account program):
 *   0. [writable, signer] payer
 *   1. [writable]         associated token account to create
 *   2. []                 wallet that owns the new ATA
 *   3. []                 token mint
 *   4. []                 system program
 *   5. []                 token program (Token-2022 on devnet)
 */
function createAssociatedTokenAccountIdempotentInstruction(
  payer: PublicKey,
  ata: PublicKey,
  owner: PublicKey,
  mint: PublicKey,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]), // AssociatedTokenAccountInstruction::CreateIdempotent
  });
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

// Devnet mint for the `testing` feature. Matches the keypair baked
// into tests/last-cat-standing.ts. A fresh devnet dry-run needs a
// Token-2022 mint at this address; see devnet-bringup.ts header.
const MINT_ADDRESS = new PublicKey(
  "CM4Xh7XWb1dQY2BRYpb8qiiR4UsH6wVrsPJfnJNWTWr5",
);
const PROGRAM_ID = new PublicKey(
  "9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286",
);

function loadRpcUrl(): string {
  const envPath = path.join(REPO_ROOT, "app", ".env.devnet");
  const content = fs.readFileSync(envPath, "utf8");
  const m = content.match(/^VITE_RPC_URL=(.+)$/m);
  if (!m) throw new Error(`VITE_RPC_URL not found in ${envPath}`);
  return m[1].trim();
}

async function main() {
  const rpcUrl = loadRpcUrl();
  console.log(`RPC: ${rpcUrl.replace(/api-key=[^&]+/, "api-key=***")}`);

  const connection = new Connection(rpcUrl, "confirmed");

  const homeId = path.join(
    process.env.HOME ?? "/root",
    ".config/solana/id.json",
  );
  const payer = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(homeId, "utf8")) as number[]),
  );
  console.log(`payer: ${payer.publicKey.toBase58()}`);

  const provider = new anchor.AnchorProvider(
    connection,
    new anchor.Wallet(payer),
    { commitment: "confirmed", preflightCommitment: "confirmed" },
  );
  anchor.setProvider(provider);

  const idl = JSON.parse(
    fs.readFileSync(
      path.join(REPO_ROOT, "target", "idl", "last_cat_standing.json"),
      "utf8",
    ),
  );
  const program = new Program(idl, provider);

  const [gameStatePDA] = PublicKey.findProgramAddressSync(
    [Buffer.from("game"), MINT_ADDRESS.toBuffer()],
    PROGRAM_ID,
  );
  const [vaultPDA] = PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), gameStatePDA.toBuffer()],
    PROGRAM_ID,
  );
  const [seedVaultPDA] = PublicKey.findProgramAddressSync(
    [Buffer.from("seed_vault"), gameStatePDA.toBuffer()],
    PROGRAM_ID,
  );
  const [roundStatsPDA] = PublicKey.findProgramAddressSync(
    [Buffer.from("round_stats"), gameStatePDA.toBuffer()],
    PROGRAM_ID,
  );

  const gameState = await program.account.gameState.fetch(gameStatePDA);
  const deadline = Number(gameState.deadline.toString());
  const now = Math.floor(Date.now() / 1000);

  console.log(`round=${gameState.round.toString()}`);
  console.log(`is_active=${gameState.isActive}`);
  console.log(`deadline=${deadline} now=${now} expired=${deadline < now}`);
  console.log(`pot_amount=${gameState.potAmount.toString()}`);
  console.log(`last_buyer=${(gameState.lastBuyer as PublicKey).toBase58()}`);

  if (!gameState.isActive) {
    console.log("\n✓ round is not active. nothing to claim");
    return;
  }
  if (deadline === 0 || deadline >= now) {
    console.log("\n✓ deadline has not passed yet. refusing to claim");
    return;
  }

  // The winner ATA already exists (we created it during the mint
  // bootstrap), but `init_if_needed` makes it safe regardless.
  const winnerPubkey = gameState.lastBuyer as PublicKey;
  const winnerAta = getAssociatedTokenAddressSync(
    MINT_ADDRESS,
    winnerPubkey,
    false,
    TOKEN_2022_PROGRAM_ID,
  );

  // Tolerant RoundStats read, mirroring backend/indexer/src/cranker.ts's
  // runClaimPot. `program.account.roundStats.fetch()` THROWS on a
  // missing/uninitialized PDA -- exactly the pre-upgrade first-settlement
  // case the on-chain degradation exists to handle. Missing / wrong-owner /
  // decode-failure / stale-round all collapse to an empty eligible set,
  // matching the contract's own fallback so this script settles instead of
  // crashing.
  let eligible: HeldEntryLike[] = [];
  const rsInfo = await connection.getAccountInfo(roundStatsPDA, "confirmed");
  if (rsInfo && rsInfo.owner.equals(PROGRAM_ID)) {
    try {
      const rs = program.coder.accounts.decode("roundStats", rsInfo.data) as {
        round: BN;
        top: HeldEntryLike[];
      };
      if (rs.round.eq(gameState.round)) {
        eligible = rs.top.filter(
          (e) =>
            !e.player.equals(PublicKey.default) &&
            !e.player.equals(winnerPubkey) &&
            e.heldSeconds.gtn(0),
        );
      }
    } catch {
      // Decode failure (stale layout / foreign data) -> no eligible pool.
    }
  }

  // Canonical order MUST match the contract's `to_bytes().cmp()` byte order,
  // or settlement reverts with PoolRecipientMismatch.
  eligible.sort(compareHeldEntries);
  const top5 = eligible.slice(0, 5);
  const poolEntries = top5.map((e) => ({
    player: e.player,
    ata: getAssociatedTokenAddressSync(MINT_ADDRESS, e.player, false, TOKEN_2022_PROGRAM_ID),
  }));

  // Pre-create any missing pool-recipient ATAs in a SEPARATE tx before the
  // settlement tx (idempotent -- a no-op for ATAs that already exist).
  if (poolEntries.length > 0) {
    const ataInfos = await connection.getMultipleAccountsInfo(
      poolEntries.map((e) => e.ata),
      "confirmed",
    );
    const createIxs = poolEntries
      .filter((_, i) => !ataInfos[i])
      .map((e) =>
        createAssociatedTokenAccountIdempotentInstruction(
          payer.publicKey,
          e.ata,
          e.player,
          MINT_ADDRESS,
        ),
      );
    if (createIxs.length > 0) {
      console.log(`\n→ pre-creating ${createIxs.length} pool recipient ATA(s)`);
      const createTx = new Transaction().add(...createIxs);
      const createSig = await sendAndConfirmTransaction(connection, createTx, [payer], {
        commitment: "confirmed",
      });
      console.log(`  ✓ ${createSig}`);
    }
  }

  const poolAtaMetas: AccountMeta[] = poolEntries.map((e) => ({
    pubkey: e.ata,
    isWritable: true,
    isSigner: false,
  }));

  console.log(`\n→ claim_pot (pool_recipients=${poolAtaMetas.length})`);
  const sig = await program.methods
    .claimPot()
    .accounts({
      caller: payer.publicKey,
      gameState: gameStatePDA,
      tokenMint: MINT_ADDRESS,
      winner: winnerPubkey,
      winnerTokenAccount: winnerAta,
      vault: vaultPDA,
      seedVault: seedVaultPDA,
      roundStats: roundStatsPDA,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .remainingAccounts(poolAtaMetas)
    .preInstructions([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 })])
    .rpc();
  console.log(`  ✓ ${sig}`);

  const after = await program.account.gameState.fetch(gameStatePDA);
  console.log("\nstate after claim:");
  console.log(`  round:      ${after.round.toString()}`);
  console.log(`  is_active:  ${after.isActive}`);
  console.log(`  pot_amount: ${after.potAmount.toString()}`);
  console.log(`  seed_amount:${after.seedAmount.toString()}`);
}

main().catch((e) => {
  console.error("\nfatal:", e);
  process.exit(1);
});
