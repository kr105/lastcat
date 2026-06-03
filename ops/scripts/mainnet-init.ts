/**
 * Mainnet initialize_game.
 *
 * One-shot: calls initialize_game on mainnet-beta so the canonical
 * GameState, vault, and seed_vault PDAs exist. Signs with
 * operator-primary (which must be funded with at least ~0.025 SOL for
 * the 3 PDA account rents plus fees).
 *
 * Does NOT seed, does NOT start a round, does NOT enter. Those are
 * follow-up decisions gated on the user actually owning $CATCOIN and
 * wanting the first round to go live.
 *
 * Reads the RPC URL from .env at repo root (key: helius mainnet rpc).
 */
import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
} from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID } from "../../lib/token2022";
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

  console.log(`gameStatePDA:    ${gameStatePDA.toBase58()}`);
  console.log(`vaultPDA:        ${vaultPDA.toBase58()}`);
  console.log(`seedVaultPDA:    ${seedVaultPDA.toBase58()}`);

  const existing = await connection.getAccountInfo(gameStatePDA);
  if (existing) {
    console.log("\nGameState already exists. Nothing to do.");
  } else {
    console.log("\ninitialize_game");
    const sig = await program.methods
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
      .rpc();
    console.log(`  ok ${sig}`);
  }

  const gameState = await program.account.gameState.fetch(gameStatePDA);
  console.log(`\nfinal game state:`);
  console.log(`  round:        ${gameState.round.toString()}`);
  console.log(`  is_active:    ${gameState.isActive}`);
  console.log(`  min_buy:      ${gameState.minBuy.toString()}`);
  console.log(`  pot_amount:   ${gameState.potAmount.toString()}`);
  console.log(`  seed_amount:  ${gameState.seedAmount.toString()}`);
  console.log(`  entry_count:  ${gameState.entryCount.toString()}`);
}

main().catch((err) => {
  console.error("\nfatal:", err);
  process.exit(1);
});
