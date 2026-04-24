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
import { Program } from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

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

  const gameState = await program.account.gameState.fetch(gameStatePDA);
  const deadline = Number(gameState.deadline.toString());
  const now = Math.floor(Date.now() / 1000);

  console.log(`round=${gameState.round.toString()}`);
  console.log(`is_active=${gameState.isActive}`);
  console.log(`deadline=${deadline} now=${now} expired=${deadline < now}`);
  console.log(`pot_amount=${gameState.potAmount.toString()}`);
  console.log(`last_buyer=${(gameState.lastBuyer as PublicKey).toBase58()}`);

  if (!gameState.isActive) {
    console.log("\n✓ round is not active — nothing to claim");
    return;
  }
  if (deadline === 0 || deadline >= now) {
    console.log("\n✓ deadline has not passed yet — refusing to claim");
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

  console.log("\n→ claim_pot");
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
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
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
