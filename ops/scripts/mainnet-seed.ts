/**
 * Mainnet seed deposit.
 *
 * Deposits the full $CATCOIN balance of the seed-deposit wallet
 * (ops/keys/seed-deposit.json) through the program's `deposit`
 * instruction. The program routes it to seed_vault between rounds and
 * before a round's first entry, and to the live pot while a round's
 * timer runs. A seed deposit becomes part of the next start_round's
 * opening pot, minus the min_buy floor kept in seed_vault.
 */
import * as anchor from "@coral-xyz/anchor";
import { BN, Program } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getAccount,
} from "../../lib/token2022";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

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

const MINT_ADDRESS = new PublicKey(
  "5gTPspC2ricuGWiYQ4Ghausg8fsq7uCrGgSVACatcoin",
);
const PROGRAM_ID = new PublicKey(
  "9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286",
);

async function main() {
  const rpcUrl = loadRpcUrlFromEnvFile();
  console.log(`RPC: ${rpcUrl.replace(/api-key=[^&]+/, "api-key=***")}`);

  const connection = new Connection(rpcUrl, "confirmed");
  const player = loadKeypair("ops/keys/seed-deposit.json");
  console.log(`seed wallet: ${player.publicKey.toBase58()}`);

  const wallet = new anchor.Wallet(player);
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

  // Token-2022 ATAs derive from a different program than classic SPL;
  // pass the program ID explicitly so the derivation lands on the
  // correct address.
  const playerAta = getAssociatedTokenAddressSync(
    MINT_ADDRESS,
    player.publicKey,
    false,
    TOKEN_2022_PROGRAM_ID,
  );
  console.log(`player ATA:  ${playerAta.toBase58()}`);

  const ata = await getAccount(
    connection,
    playerAta,
    "confirmed",
    TOKEN_2022_PROGRAM_ID,
  );
  console.log(`player balance: ${ata.amount.toString()} (raw, 6 decimals)`);
  if (ata.amount === BigInt(0)) {
    throw new Error("player has no $CATCOIN to deposit");
  }

  const seedBefore = await getAccount(
    connection,
    seedVaultPDA,
    "confirmed",
    TOKEN_2022_PROGRAM_ID,
  );
  console.log(`seed_vault before: ${seedBefore.amount.toString()}`);

  const amount = new BN(ata.amount.toString());
  console.log(`\ndeposit ${amount.toString()}`);
  const sig = await program.methods
    .deposit(amount)
    .accounts({
      player: player.publicKey,
      gameState: gameStatePDA,
      tokenMint: MINT_ADDRESS,
      playerTokenAccount: playerAta,
      vault: vaultPDA,
      seedVault: seedVaultPDA,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
    })
    .rpc();
  console.log(`  ok ${sig}`);

  const seedAfter = await getAccount(
    connection,
    seedVaultPDA,
    "confirmed",
    TOKEN_2022_PROGRAM_ID,
  );
  console.log(`\nseed_vault after:  ${seedAfter.amount.toString()}`);

  const gs = await program.account.gameState.fetch(gameStatePDA);
  console.log(`game_state.seed_amount: ${gs.seedAmount.toString()}`);
}

main().catch((err) => {
  console.error("\nfatal:", err);
  process.exit(1);
});
