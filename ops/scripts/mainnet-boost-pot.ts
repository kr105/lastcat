/**
 * Mainnet pot boost via direct SPL transfer.
 *
 * Drains the seed-deposit wallet's full $CATCOIN balance into the active
 * game's vault PDA. Bypasses the contract's `deposit` instruction
 * (which would route to seed_vault when the round's timer has not
 * started yet) by issuing a raw Token-2022 transfer_checked straight
 * to the vault token account.
 *
 * Safe by design: the vault is a PDA-owned Token-2022 account, so any
 * balance sitting there is absorbed into the live pot by start_round
 * (it reads vault.amount, not game.pot_amount) and distributed by
 * claim_pot (which also reads the live vault balance). The NOTE in
 * start_round (programs/last-cat-standing/src/lib.rs) explains why the
 * program accepts a stray vault balance.
 *
 * Usage:
 *   1. Transfer the $CATCOIN you want to add to the pot (plus ~0.001 SOL
 *      for the tx fee) to the seed-deposit wallet
 *      A373ZKnoMSkv6cMcrEper1jLaUGiQYUV4rz7kAtetFUT
 *   2. npx tsx ops/scripts/mainnet-boost-pot.ts
 *
 * The script signs with ops/keys/seed-deposit.json and transfers the
 * entire ATA balance. It does not touch program state, so the indexer
 * sees no event for this tx. The web app shows the live vault balance,
 * so the boost appears as soon as the transfer confirms; the stored
 * game.pot_amount catches up on the next start_round, enter_round, or
 * deposit routed to the vault.
 */

import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
} from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getAccount,
  createTransferCheckedInstruction,
} from "../../lib/token2022";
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
const DECIMALS = 6;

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

async function main() {
  const rpcUrl = loadRpcUrlFromEnvFile();
  console.log(`RPC: ${rpcUrl.replace(/api-key=[^&]+/, "api-key=***")}`);

  const connection = new Connection(rpcUrl, "confirmed");
  const payer = loadKeypair("ops/keys/seed-deposit.json");
  console.log(`seed wallet: ${payer.publicKey.toBase58()}`);

  const [gameStatePDA] = PublicKey.findProgramAddressSync(
    [Buffer.from("game"), MINT_ADDRESS.toBuffer()],
    PROGRAM_ID,
  );
  const [vaultPDA] = PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), gameStatePDA.toBuffer()],
    PROGRAM_ID,
  );
  console.log(`vault:       ${vaultPDA.toBase58()}`);

  const payerAta = getAssociatedTokenAddressSync(
    MINT_ADDRESS,
    payer.publicKey,
    false,
    TOKEN_2022_PROGRAM_ID,
  );
  console.log(`payer ATA:   ${payerAta.toBase58()}`);

  const ataBefore = await getAccount(
    connection,
    payerAta,
    "confirmed",
    TOKEN_2022_PROGRAM_ID,
  );
  console.log(`payer balance: ${ataBefore.amount.toString()} (raw, 6 decimals)`);
  if (ataBefore.amount === BigInt(0)) {
    throw new Error("payer ATA has no $CATCOIN");
  }

  const vaultBefore = await getAccount(
    connection,
    vaultPDA,
    "confirmed",
    TOKEN_2022_PROGRAM_ID,
  );
  console.log(`vault before:  ${vaultBefore.amount.toString()}`);

  const ix = createTransferCheckedInstruction(
    payerAta,
    MINT_ADDRESS,
    vaultPDA,
    payer.publicKey,
    ataBefore.amount,
    DECIMALS,
    [],
    TOKEN_2022_PROGRAM_ID,
  );

  const tx = new Transaction().add(ix);
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = payer.publicKey;
  tx.sign(payer);

  console.log(`\ntransferring ${ataBefore.amount.toString()} -> vault`);
  const sig = await connection.sendRawTransaction(tx.serialize());
  await connection.confirmTransaction(sig, "confirmed");
  console.log(`  ok ${sig}`);

  const vaultAfter = await getAccount(
    connection,
    vaultPDA,
    "confirmed",
    TOKEN_2022_PROGRAM_ID,
  );
  console.log(`vault after:   ${vaultAfter.amount.toString()}`);
}

main().catch((err) => {
  console.error("\nfatal:", err);
  process.exit(1);
});
