/**
 * Mainnet start_round.
 *
 * Manual kick-off for the next round on mainnet. Runs when the
 * cranker's auto-start is disabled (ENABLE_AUTO_START_ROUND=false)
 * and we want round transitions to be tied to announcements instead
 * of happening the instant a round settles.
 *
 * Behaviour:
 *   1. Reads the current GameState
 *   2. If is_active is true already, logs and exits (no-op)
 *   3. If seed_vault < min_buy, fails loudly. Unlike the devnet
 *      variant, we do NOT auto-deposit from a hot wallet: topping up
 *      seed on mainnet is a deliberate, separately-authorised action
 *      (see mainnet-seed.ts).
 *   4. Calls start_round signed by operator-primary
 *   5. Prints the state after
 *
 * Usage:
 *   npx tsx ops/scripts/mainnet-start-round.ts
 *
 * Reads the RPC URL from .env at repo root (key: helius mainnet rpc).
 */

import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID } from "../../lib/token2022";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

const MINT_ADDRESS = new PublicKey(
  "5gTPspC2ricuGWiYQ4Ghausg8fsq7uCrGgSVACatcoin",
);
const PROGRAM_ID = new PublicKey(
  "9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286",
);

function loadRpcUrlFromEnvFile(): string {
  const envPath = path.join(REPO_ROOT, ".env");
  const content = fs.readFileSync(envPath, "utf8");
  const match = content.match(/^helius mainnet rpc\s*=\s*(.+)$/m);
  if (!match) throw new Error(`'helius mainnet rpc' not found in ${envPath}`);
  return match[1].trim();
}

function loadKeypair(relPath: string): Keypair {
  const abs = path.join(REPO_ROOT, relPath);
  const json = JSON.parse(fs.readFileSync(abs, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(json));
}

async function main(): Promise<void> {
  const rpcUrl = loadRpcUrlFromEnvFile();
  console.log(`RPC: ${rpcUrl.replace(/api-key=[^&]+/, "api-key=***")}`);

  const connection = new Connection(rpcUrl, "confirmed");
  const operatorPrimary = loadKeypair("ops/keys/operator-primary.json");
  console.log(`operator primary: ${operatorPrimary.publicKey.toBase58()}`);

  const wallet = new anchor.Wallet(operatorPrimary);
  const provider = new anchor.AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  anchor.setProvider(provider);

  const idlPath = path.join(
    REPO_ROOT,
    "target",
    "idl",
    "last_cat_standing.json",
  );
  const idl = JSON.parse(fs.readFileSync(idlPath, "utf8"));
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

  const game = await program.account.gameState.fetch(gameStatePDA);
  const round = (game.round as { toString: () => string }).toString();
  const isActive = game.isActive as boolean;
  const potAmount = (game.potAmount as { toString: () => string }).toString();
  const seedAmount = (game.seedAmount as { toString: () => string }).toString();
  const minBuy = (game.minBuy as { toString: () => string }).toString();

  console.log(`\nstate before:`);
  console.log(`  round:        ${round}`);
  console.log(`  is_active:    ${isActive}`);
  console.log(`  pot_amount:   ${potAmount}`);
  console.log(`  seed_amount:  ${seedAmount}`);
  console.log(`  min_buy:      ${minBuy}`);

  if (isActive) {
    console.log("\nround already active. nothing to do.");
    return;
  }

  if (BigInt(seedAmount) < BigInt(minBuy)) {
    throw new Error(
      `seed_vault (${seedAmount}) < min_buy (${minBuy}). Run ops/scripts/mainnet-seed.ts after depositing $CATCOIN to the throwaway wallet, then retry.`,
    );
  }

  console.log("\nstart_round");
  const sig = await program.methods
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
    .rpc();
  console.log(`  ok ${sig}`);

  const after = await program.account.gameState.fetch(gameStatePDA);
  console.log("\nstate after:");
  console.log(`  round:        ${(after.round as { toString: () => string }).toString()}`);
  console.log(`  is_active:    ${after.isActive as boolean}`);
  console.log(`  pot_amount:   ${(after.potAmount as { toString: () => string }).toString()}`);
  console.log(`  seed_amount:  ${(after.seedAmount as { toString: () => string }).toString()}`);
  console.log(`  deadline:     ${(after.deadline as { toString: () => string }).toString()}`);
  console.log(`  entry_count:  ${(after.entryCount as { toString: () => string }).toString()}`);
}

main().catch((err) => {
  console.error("\nfatal:", err);
  process.exit(1);
});
