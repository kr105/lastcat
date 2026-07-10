/**
 * Devnet bring-up script.
 *
 * One-shot: funds the operator primary (so it can pay for PDA account
 * inits), then walks through the lifecycle:
 *
 *   1. initialize_game   (signed by operator primary)
 *   2. deposit(MIN_BUY)  (signed by default wallet. has the $CATCOIN supply)
 *   3. start_round       (signed by operator primary)
 *   4. enter_round       (signed by default wallet)
 *
 * After step 4 the game has:
 *   - An active round with entry_count = 1
 *   - A KeyPurchased event in the tx logs
 *   - deadline = now + BASE_TIME_EXTENSION (5 minutes)
 *
 * Which is exactly what the indexer needs to see in order to populate
 * `rounds` + `entries` rows for end-to-end verification.
 *
 * Run with:
 *   npx tsx ops/scripts/devnet-bringup.ts
 *
 * Reads the RPC URL from app/.env.devnet so the Helius key never hits
 * the shell/command history.
 */

import * as anchor from "@coral-xyz/anchor";
import { BN, Program } from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "../../lib/token2022";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

// ── Paths ──────────────────────────────────────────────────────────────────

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

// ── Config ─────────────────────────────────────────────────────────────────

function loadRpcUrlFromEnvFile(): string {
  const envPath = path.join(REPO_ROOT, "app", ".env.devnet");
  const content = fs.readFileSync(envPath, "utf8");
  const match = content.match(/^VITE_RPC_URL=(.+)$/m);
  if (!match) throw new Error(`VITE_RPC_URL not found in ${envPath}`);
  return match[1].trim();
}

function loadKeypair(relPath: string): Keypair {
  const abs = path.join(REPO_ROOT, relPath);
  const json = JSON.parse(fs.readFileSync(abs, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(json));
}

// Devnet mint for the `testing` feature. Matches the keypair baked
// into tests/last-cat-standing.ts so the contract built with
// --features testing accepts it at initialize_game. For a fresh devnet
// dry-run create a Token-2022 mint at this address via:
//   spl-token create-token --program-id TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb <keyfile>
// with the matching keypair secret.
const MINT_ADDRESS = new PublicKey(
  "CM4Xh7XWb1dQY2BRYpb8qiiR4UsH6wVrsPJfnJNWTWr5",
);
const PROGRAM_ID = new PublicKey(
  "9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286",
);
const DECIMALS = 6;
const MIN_BUY = new BN(1000).mul(new BN(10).pow(new BN(DECIMALS))); // 1_000 $CATCOIN
const SEED_AMOUNT = MIN_BUY; // one min buy is enough to start the round

// ── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const rpcUrl = loadRpcUrlFromEnvFile();
  console.log(`RPC: ${rpcUrl.replace(/api-key=[^&]+/, "api-key=***")}`);

  const connection = new Connection(rpcUrl, "confirmed");

  // Default wallet lives in homedir, not in the repo. Load it directly
  // so it doesn't go through loadKeypair's REPO_ROOT join.
  const homeId = path.join(
    process.env.HOME ?? "/root",
    ".config/solana/id.json",
  );
  const payer = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(homeId, "utf8")) as number[]),
  );

  const operatorPrimary = loadKeypair("ops/keys/devnet-operator-primary.json");
  const operatorBackup = loadKeypair("ops/keys/devnet-operator-backup.json");
  const operatorTertiary = loadKeypair(
    "ops/keys/devnet-operator-tertiary.json",
  );

  console.log(`payer:           ${payer.publicKey.toBase58()}`);
  console.log(`operator primary: ${operatorPrimary.publicKey.toBase58()}`);

  // Anchor provider wired with payer as the default signer.
  const wallet = new anchor.Wallet(payer);
  const provider = new anchor.AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  anchor.setProvider(provider);

  // Load IDL from target/idl.
  const idlPath = path.join(
    REPO_ROOT,
    "target",
    "idl",
    "last_cat_standing.json",
  );
  const idl = JSON.parse(fs.readFileSync(idlPath, "utf8"));
  const program = new Program(idl, provider);

  // ── Derive PDAs ──────────────────────────────────────────────────────────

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

  console.log(`gameStatePDA:    ${gameStatePDA.toBase58()}`);
  console.log(`vaultPDA:        ${vaultPDA.toBase58()}`);
  console.log(`seedVaultPDA:    ${seedVaultPDA.toBase58()}`);
  console.log(`roundStatsPDA:   ${roundStatsPDA.toBase58()}`);

  // Player token account = canonical ATA for (payer, mint). We already
  // minted 10M tokens to this ATA during the mint setup.
  const payerAta = getAssociatedTokenAddressSync(
    MINT_ADDRESS,
    payer.publicKey,
    false,
    TOKEN_2022_PROGRAM_ID,
  );
  console.log(`payer ATA:       ${payerAta.toBase58()}`);

  // ── 0. Check if game is already initialized ─────────────────────────────

  const existing = await connection.getAccountInfo(gameStatePDA);
  if (existing) {
    console.log("\n⚠  GameState already exists. skipping initialize_game");
  } else {
    // ── 1. Fund the operator primary so it can pay for 3 PDA inits ────────

    console.log("\n→ funding operator primary with 0.03 SOL");
    const fundTx = await provider.sendAndConfirm(
      new anchor.web3.Transaction().add(
        SystemProgram.transfer({
          fromPubkey: payer.publicKey,
          toPubkey: operatorPrimary.publicKey,
          lamports: Math.floor(0.03 * LAMPORTS_PER_SOL),
        }),
      ),
    );
    console.log(`  ✓ ${fundTx}`);

    // ── 2. initialize_game ────────────────────────────────────────────────

    console.log("\n→ initialize_game");
    const initTx = await program.methods
      .initializeGame()
      .accounts({
        authority: operatorPrimary.publicKey,
        tokenMint: MINT_ADDRESS,
        gameState: gameStatePDA,
        vault: vaultPDA,
        seedVault: seedVaultPDA,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        rent: SYSVAR_RENT_PUBKEY,
      })
      .signers([operatorPrimary])
      .rpc();
    console.log(`  ✓ ${initTx}`);
  }

  // Re-fetch GameState to figure out whether to seed or start.
  let gameState = await program.account.gameState.fetch(gameStatePDA);
  console.log(`\ngame state after init:`);
  console.log(`  round:      ${gameState.round.toString()}`);
  console.log(`  is_active:  ${gameState.isActive}`);
  console.log(`  min_buy:    ${gameState.minBuy.toString()}`);
  console.log(`  pot_amount: ${gameState.potAmount.toString()}`);
  console.log(`  seed_amount:${gameState.seedAmount.toString()}`);

  // ── 3. deposit seed ────────────────────────────────────────────────────

  if (gameState.seedAmount.lt(gameState.minBuy)) {
    console.log(`\n→ deposit(${SEED_AMOUNT.toString()}) to seed_vault`);
    const depTx = await program.methods
      .deposit(SEED_AMOUNT)
      .accounts({
        player: payer.publicKey,
        gameState: gameStatePDA,
        tokenMint: MINT_ADDRESS,
        playerTokenAccount: payerAta,
        vault: vaultPDA,
        seedVault: seedVaultPDA,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      })
      .rpc();
    console.log(`  ✓ ${depTx}`);
  } else {
    console.log(`\n✓ seed_vault already has ${gameState.seedAmount.toString()}`);
  }

  // ── 4. start_round ─────────────────────────────────────────────────────

  gameState = await program.account.gameState.fetch(gameStatePDA);
  if (!gameState.isActive) {
    console.log("\n→ start_round");
    const startTx = await program.methods
      .startRound()
      .accounts({
        caller: operatorPrimary.publicKey,
        gameState: gameStatePDA,
        tokenMint: MINT_ADDRESS,
        vault: vaultPDA,
        seedVault: seedVaultPDA,
        roundStats: roundStatsPDA,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([operatorPrimary])
      .rpc();
    console.log(`  ✓ ${startTx}`);
  } else {
    console.log("\n✓ round already active");
  }

  // ── 5. enter_round (first entry) ───────────────────────────────────────

  gameState = await program.account.gameState.fetch(gameStatePDA);
  if (gameState.entryCount.eq(new BN(0))) {
    console.log("\n→ enter_round (first entry)");
    const enterTx = await program.methods
      .enterRound()
      .accounts({
        player: payer.publicKey,
        gameState: gameStatePDA,
        tokenMint: MINT_ADDRESS,
        playerTokenAccount: payerAta,
        vault: vaultPDA,
        roundStats: roundStatsPDA,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      })
      .rpc();
    console.log(`  ✓ ${enterTx}`);
  } else {
    console.log(`\n✓ round already has ${gameState.entryCount.toString()} entries`);
  }

  // ── Final state ────────────────────────────────────────────────────────

  gameState = await program.account.gameState.fetch(gameStatePDA);
  console.log(`\nfinal game state:`);
  console.log(`  round:        ${gameState.round.toString()}`);
  console.log(`  is_active:    ${gameState.isActive}`);
  console.log(`  entry_count:  ${gameState.entryCount.toString()}`);
  console.log(`  pot_amount:   ${gameState.potAmount.toString()}`);
  console.log(`  seed_amount:  ${gameState.seedAmount.toString()}`);
  console.log(`  deadline:     ${gameState.deadline.toString()}`);
  console.log(`  last_buyer:   ${gameState.lastBuyer.toBase58()}`);

  // Silence unused var warnings for the backup/tertiary operators.
  // they exist to document the deployed key set even though this script
  // only uses the primary.
  void operatorBackup;
  void operatorTertiary;
}

main().catch((err) => {
  console.error("\nfatal:", err);
  process.exit(1);
});
