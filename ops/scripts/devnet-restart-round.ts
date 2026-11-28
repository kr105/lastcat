/**
 * Stand-in for the bot cranker's "start next round" responsibility.
 *
 * Idempotent end-of-round restart:
 *   1. Reads the current GameState
 *   2. If is_active is false and seed_vault < min_buy, deposits enough
 *      $CATCOIN from the payer wallet to top up the seed
 *   3. Calls start_round (signed by operator primary)
 *
 * No-ops cleanly if a round is already live, or refuses to do anything
 * if the GameState account doesn't exist yet (run devnet-bringup first).
 *
 * Usage:
 *   npx tsx ops/scripts/devnet-restart-round.ts
 */

import * as anchor from "@coral-xyz/anchor";
import { BN, Program } from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
} from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "../../lib/token2022";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

// Devnet mint for the `testing` feature. Matches the keypair baked
// into tests/last-cat-standing.ts so the contract built with
// --features testing accepts it at initialize_game. A fresh devnet
// dry-run needs a Token-2022 mint at this address (create via
// `spl-token create-token --program-id TokenzQd... <keyfile>` with
// the matching secret).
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

const PUBLIC_DEVNET = "https://api.devnet.solana.com";

/**
 * Custom fetch that retries on transient 5xx / network errors and
 * silently falls back to the public devnet RPC if Helius keeps failing.
 * Devnet edges are flaky enough that hard-coding a single endpoint is
 * a bad bet for one-shot scripts.
 */
function makeResilientFetch(primary: string) {
  return async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const targets = [primary, PUBLIC_DEVNET];
    let lastErr: unknown = null;
    for (const target of targets) {
      // Rewrite the URL to point at the candidate endpoint while
      // preserving the request body/headers/method.
      const url = typeof input === "string" || input instanceof URL
        ? target
        : new Request(target, input);
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const res = await fetch(url, init);
          if (res.status >= 500 || res.status === 429) {
            // Transient: back off and retry on the same target.
            await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
            continue;
          }
          return res;
        } catch (err) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
        }
      }
      // All attempts on this target failed; try the next one.
    }
    throw lastErr ?? new Error("All RPC endpoints exhausted");
  };
}

function loadKeypair(relPath: string): Keypair {
  const abs = path.join(REPO_ROOT, relPath);
  return Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(abs, "utf8")) as number[]),
  );
}

async function main() {
  const rpcUrl = loadRpcUrl();
  console.log(`RPC: ${rpcUrl.replace(/api-key=[^&]+/, "api-key=***")} (with retry + public-devnet fallback)`);

  const connection = new Connection(rpcUrl, {
    commitment: "confirmed",
    fetch: makeResilientFetch(rpcUrl) as typeof fetch,
  });

  const homeId = path.join(
    process.env.HOME ?? "/root",
    ".config/solana/id.json",
  );
  const payer = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(homeId, "utf8")) as number[]),
  );
  const operatorPrimary = loadKeypair("ops/keys/devnet-operator-primary.json");

  console.log(`payer:           ${payer.publicKey.toBase58()}`);
  console.log(`operator primary:${operatorPrimary.publicKey.toBase58()}`);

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
  const payerAta = getAssociatedTokenAddressSync(
    MINT_ADDRESS,
    payer.publicKey,
    false,
    TOKEN_2022_PROGRAM_ID,
  );

  const game = await program.account.gameState.fetch(gameStatePDA);

  console.log(`\nstate before:`);
  console.log(`  round:      ${game.round.toString()}`);
  console.log(`  is_active:  ${game.isActive}`);
  console.log(`  pot:        ${game.potAmount.toString()}`);
  console.log(`  seed:       ${game.seedAmount.toString()}`);
  console.log(`  min_buy:    ${game.minBuy.toString()}`);

  if (game.isActive) {
    console.log("\n✓ round already active, nothing to do");
    return;
  }

  // Ensure we have ≥ min_buy in the seed vault, topping up from the
  // payer ATA if necessary. The bot would normally fund this from a
  // dedicated top-up wallet, but for devnet bring-up the payer's
  // 10M-supply ATA is fine.
  const minBuy = new BN(game.minBuy.toString());
  const seed = new BN(game.seedAmount.toString());
  if (seed.lt(minBuy)) {
    const topUp = minBuy.sub(seed);
    console.log(
      `\n→ deposit(${topUp.toString()}) to top seed_vault up to min_buy`,
    );
    const depTx = await program.methods
      .deposit(topUp)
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
    console.log(`\n✓ seed_vault has ${seed.toString()} ≥ min_buy`);
  }

  // Operator primary needs SOL to pay the start_round fee.
  const opBalance = await connection.getBalance(operatorPrimary.publicKey);
  if (opBalance < 0.005 * LAMPORTS_PER_SOL) {
    console.log("\n→ topping up operator primary fee bucket");
    const fundTx = await provider.sendAndConfirm(
      new anchor.web3.Transaction().add(
        SystemProgram.transfer({
          fromPubkey: payer.publicKey,
          toPubkey: operatorPrimary.publicKey,
          lamports: Math.floor(0.01 * LAMPORTS_PER_SOL),
        }),
      ),
    );
    console.log(`  ✓ ${fundTx}`);
  }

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

  const after = await program.account.gameState.fetch(gameStatePDA);
  console.log("\nstate after:");
  console.log(`  round:        ${after.round.toString()}`);
  console.log(`  is_active:    ${after.isActive}`);
  console.log(`  pot:          ${after.potAmount.toString()}`);
  console.log(`  seed:         ${after.seedAmount.toString()}`);
  console.log(`  deadline:     ${after.deadline.toString()}`);
  console.log(`  entry_count:  ${after.entryCount.toString()}`);
}

main().catch((err) => {
  console.error("\nfatal:", err);
  process.exit(1);
});
