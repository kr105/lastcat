import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { LastCatStanding } from "../target/types/last_cat_standing";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  AuthorityType,
  createMint,
  createAccount,
  createAssociatedTokenAccount,
  mintTo,
  setAuthority,
  getAccount,
  getMint,
  getAssociatedTokenAddressSync,
} from "../lib/token2022";
import { expect } from "chai";
import * as fs from "fs";
import * as path from "path";

// ── Test keypairs ────────────────────────────────────────────────────────────
// The mint secret is inline because the test relies on its public key
// matching OFFICIAL_MINT under the `testing` feature. The operator
// primary is loaded from ops/keys/devnet-operator-primary.json so the
// same keypair that passes the contract's is_authorized_operator check
// on devnet also passes it in local anchor tests.

const TEST_MINT_SECRET = Uint8Array.from([
  119, 38, 144, 117, 36, 21, 151, 219, 156, 76, 32, 129, 186, 16, 61, 68, 138,
  160, 8, 57, 233, 116, 61, 159, 77, 121, 232, 108, 165, 174, 248, 199, 168,
  148, 41, 174, 2, 239, 53, 99, 66, 100, 154, 26, 211, 109, 69, 28, 76, 225,
  132, 212, 137, 200, 66, 59, 129, 152, 125, 180, 74, 243, 235, 242,
]);

const mintKeypair = Keypair.fromSecretKey(TEST_MINT_SECRET);
const authorityKeypair = Keypair.fromSecretKey(
  Uint8Array.from(
    JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, "..", "ops", "keys", "devnet-operator-primary.json"),
        "utf8",
      ),
    ) as number[],
  ),
);

const EXPECTED_MINT = "CM4Xh7XWb1dQY2BRYpb8qiiR4UsH6wVrsPJfnJNWTWr5";
const EXPECTED_AUTHORITY = "73co89LNcw9S5jH5gfWNP846YchUJQByGVV5GpFrDh6i";

// ── Constants (mirror the contract: 60% winner, 20% pool, 10% seed, 10% burn) ─

const DECIMALS = 6;
const MIN_BUY = 1000 * 10 ** DECIMALS;
const BASE_TIME_EXTENSION = 180;
const MIN_TIME_EXTENSION = 5;
const DECAY_RATE_BPS = 1200;
const WINNER_FEE_BPS = 6000; // 60%
const POOL_FEE_BPS = 2000; // 20% held-time pool (new)
const SEED_FEE_BPS = 1000; // 10%
const BURN_FEE_BPS = 1000; // 10%

// ── Helpers ─────────────────────────────────────────────────────────────────

function calcTimeExtension(entries: number): number {
  if (entries >= 40) return MIN_TIME_EXTENSION;
  let result = BASE_TIME_EXTENSION;
  const multiplier = 10000 - DECAY_RATE_BPS;
  for (let i = 0; i < entries; i++) {
    result = Math.floor((result * multiplier) / 10000);
  }
  return Math.max(MIN_TIME_EXTENSION, result);
}

async function airdrop(
  conn: anchor.web3.Connection,
  pk: PublicKey,
  lamports: number
) {
  const sig = await conn.requestAirdrop(pk, lamports);
  await conn.confirmTransaction(sig, "confirmed");
}

function findGameStatePDA(
  pid: PublicKey,
  mint: PublicKey
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("game"), mint.toBuffer()],
    pid
  );
}
function findVaultPDA(pid: PublicKey, gs: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), gs.toBuffer()],
    pid
  );
}
function findSeedVaultPDA(pid: PublicKey, gs: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("seed_vault"), gs.toBuffer()],
    pid
  );
}
function findRoundStatsPDA(pid: PublicKey, gs: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("round_stats"), gs.toBuffer()],
    pid
  );
}
function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("last-cat-standing (60/20/10/10 split: winner/pool/seed/burn)", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.lastCatStanding as Program<LastCatStanding>;
  const connection = provider.connection;

  let tokenMint: PublicKey;
  let gameStatePDA: PublicKey;
  let gameStateBump: number;
  let vaultPDA: PublicKey;
  let seedVaultPDA: PublicKey;

  const player1 = Keypair.generate();
  const player2 = Keypair.generate();
  const player3 = Keypair.generate();
  const player4 = Keypair.generate();
  const cranker = Keypair.generate();
  // Extra funded players for the full-board (5-recipient) pool test below —
  // that test needs 6 distinct entrants (5 eligible non-winner holders + 1
  // winner), and player1..player3 alone aren't enough.
  const player5 = Keypair.generate();
  const player6 = Keypair.generate();
  const player7 = Keypair.generate();

  let player1ATA: PublicKey;
  let player2ATA: PublicKey;
  let player3ATA: PublicKey;
  let player4TokenAccount: PublicKey;
  let player5ATA: PublicKey;
  let player6ATA: PublicKey;
  let player7ATA: PublicKey;
  let authorityATA: PublicKey;
  let altMint: PublicKey;

  let initialMintSupply: bigint;

  // ── Setup ─────────────────────────────────────────────────────────────

  before(async () => {
    expect(mintKeypair.publicKey.toBase58()).to.equal(EXPECTED_MINT);
    expect(authorityKeypair.publicKey.toBase58()).to.equal(EXPECTED_AUTHORITY);

    const sol = 100 * LAMPORTS_PER_SOL;
    await Promise.all([
      airdrop(connection, authorityKeypair.publicKey, sol),
      airdrop(connection, player1.publicKey, sol),
      airdrop(connection, player2.publicKey, sol),
      airdrop(connection, player3.publicKey, sol),
      airdrop(connection, player4.publicKey, sol),
      airdrop(connection, cranker.publicKey, sol),
      airdrop(connection, player5.publicKey, sol),
      airdrop(connection, player6.publicKey, sol),
      airdrop(connection, player7.publicKey, sol),
    ]);

    tokenMint = await createMint(
      connection,
      authorityKeypair,
      authorityKeypair.publicKey,
      null,
      DECIMALS,
      mintKeypair,
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    expect(tokenMint.toBase58()).to.equal(EXPECTED_MINT);
    altMint = await createMint(
      connection,
      authorityKeypair,
      authorityKeypair.publicKey,
      null,
      DECIMALS,
      undefined,
      undefined,
      TOKEN_2022_PROGRAM_ID
    );

    [gameStatePDA, gameStateBump] = findGameStatePDA(
      program.programId,
      tokenMint
    );
    [vaultPDA] = findVaultPDA(program.programId, gameStatePDA);
    [seedVaultPDA] = findSeedVaultPDA(program.programId, gameStatePDA);

    const amt = BigInt(10_000_000) * BigInt(10 ** DECIMALS);
    player1ATA = await createAssociatedTokenAccount(
      connection,
      player1,
      tokenMint,
      player1.publicKey,
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    player2ATA = await createAssociatedTokenAccount(
      connection,
      player2,
      tokenMint,
      player2.publicKey,
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    player3ATA = await createAssociatedTokenAccount(
      connection,
      player3,
      tokenMint,
      player3.publicKey,
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    player4TokenAccount = await createAccount(
      connection,
      player4,
      tokenMint,
      player4.publicKey,
      undefined,
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    player5ATA = await createAssociatedTokenAccount(
      connection,
      player5,
      tokenMint,
      player5.publicKey,
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    player6ATA = await createAssociatedTokenAccount(
      connection,
      player6,
      tokenMint,
      player6.publicKey,
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    player7ATA = await createAssociatedTokenAccount(
      connection,
      player7,
      tokenMint,
      player7.publicKey,
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    authorityATA = await createAssociatedTokenAccount(
      connection,
      authorityKeypair,
      tokenMint,
      authorityKeypair.publicKey,
      undefined,
      TOKEN_2022_PROGRAM_ID
    );

    await Promise.all([
      mintTo(
        connection,
        authorityKeypair,
        tokenMint,
        player1ATA,
        authorityKeypair,
        amt,
        [],
        undefined,
        TOKEN_2022_PROGRAM_ID
      ),
      mintTo(
        connection,
        authorityKeypair,
        tokenMint,
        player2ATA,
        authorityKeypair,
        amt,
        [],
        undefined,
        TOKEN_2022_PROGRAM_ID
      ),
      mintTo(
        connection,
        authorityKeypair,
        tokenMint,
        player3ATA,
        authorityKeypair,
        amt,
        [],
        undefined,
        TOKEN_2022_PROGRAM_ID
      ),
      mintTo(
        connection,
        authorityKeypair,
        tokenMint,
        player4TokenAccount,
        authorityKeypair,
        amt,
        [],
        undefined,
        TOKEN_2022_PROGRAM_ID
      ),
      mintTo(
        connection,
        authorityKeypair,
        tokenMint,
        authorityATA,
        authorityKeypair,
        amt,
        [],
        undefined,
        TOKEN_2022_PROGRAM_ID
      ),
      mintTo(
        connection,
        authorityKeypair,
        tokenMint,
        player5ATA,
        authorityKeypair,
        amt,
        [],
        undefined,
        TOKEN_2022_PROGRAM_ID
      ),
      mintTo(
        connection,
        authorityKeypair,
        tokenMint,
        player6ATA,
        authorityKeypair,
        amt,
        [],
        undefined,
        TOKEN_2022_PROGRAM_ID
      ),
      mintTo(
        connection,
        authorityKeypair,
        tokenMint,
        player7ATA,
        authorityKeypair,
        amt,
        [],
        undefined,
        TOKEN_2022_PROGRAM_ID
      ),
    ]);

    // Revoke mint authority so initialize_game passes the
    // MintHasMintAuthority check (contract requires fixed supply).
    // Must happen AFTER minting; once revoked no more tokens can
    // ever be created.
    await setAuthority(
      connection,
      authorityKeypair,
      tokenMint,
      authorityKeypair,
      AuthorityType.MintTokens,
      null,
      [],
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    await setAuthority(
      connection,
      authorityKeypair,
      altMint,
      authorityKeypair,
      AuthorityType.MintTokens,
      null,
      [],
      undefined,
      TOKEN_2022_PROGRAM_ID
    );

    initialMintSupply = (
      await getMint(connection, tokenMint, undefined, TOKEN_2022_PROGRAM_ID)
    ).supply;
  });

  // ── A5 held-time pool helpers ─────────────────────────────────────────

  function ata(owner: PublicKey): PublicKey {
    return getAssociatedTokenAddressSync(
      tokenMint,
      owner,
      false,
      TOKEN_2022_PROGRAM_ID
    );
  }

  // Mirrors the on-chain `eligible_top5`: drop winner/default/zero, sort by
  // held-seconds DESC then pubkey-bytes ASC, take 5. The remaining-account
  // order the contract validates against is exactly this order.
  function computeEligible(
    top: { player: PublicKey; heldSeconds: BN }[],
    winner: PublicKey
  ): { player: PublicKey; heldSeconds: BN }[] {
    return top
      .filter(
        (e) =>
          !e.player.equals(winner) &&
          !e.player.equals(PublicKey.default) &&
          e.heldSeconds.gtn(0)
      )
      .sort((a, b) => {
        const d = b.heldSeconds.cmp(a.heldSeconds); // held DESC
        if (d !== 0) return d;
        return Buffer.compare(a.player.toBuffer(), b.player.toBuffer()); // pubkey ASC
      })
      .slice(0, 5);
  }

  // Permissionless claim that distributes the held-time pool. `recipients` are
  // the eligible holders' canonical ATAs, in `computeEligible` order. The
  // compute-unit bump is required: 5 pool transfers + winner/seed/burn can
  // exceed the 200k default.
  async function claimWithPool(
    gs: PublicKey,
    winner: PublicKey,
    recipients: PublicKey[]
  ): Promise<string> {
    const [vault] = findVaultPDA(program.programId, gs);
    const [seedVault] = findSeedVaultPDA(program.programId, gs);
    const [roundStats] = findRoundStatsPDA(program.programId, gs);
    return program.methods
      .claimPot()
      .accountsStrict({
        caller: cranker.publicKey,
        gameState: gs,
        tokenMint,
        winner,
        winnerTokenAccount: ata(winner),
        vault,
        seedVault,
        roundStats,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .preInstructions([
        anchor.web3.ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
      ])
      .remainingAccounts(
        recipients.map((pubkey) => ({
          pubkey,
          isWritable: true,
          isSigner: false,
        }))
      )
      .signers([cranker])
      .rpc();
  }

  async function enterRound(kp: Keypair, tokenAccount: PublicKey) {
    const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
    await program.methods
      .enterRound()
      .accountsStrict({
        player: kp.publicKey,
        gameState: gameStatePDA,
        tokenMint,
        playerTokenAccount: tokenAccount,
        vault: vaultPDA,
        roundStats,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      })
      .signers([kp])
      .rpc();
  }

  async function currentBlockTime(): Promise<number> {
    const slot = await connection.getSlot();
    return (await connection.getBlockTime(slot))!;
  }

  async function waitForExpiry() {
    const gs = await program.account.gameState.fetch(gameStatePDA);
    const now = await currentBlockTime();
    const wait = gs.deadline.toNumber() - now + 3;
    if (wait > 0) await sleep(wait * 1000);
  }

  async function ensureSeedAndStart() {
    const seedBal = Number(
      (await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID))
        .amount
    );
    if (seedBal < MIN_BUY) {
      await program.methods
        .deposit(new BN(MIN_BUY))
        .accountsStrict({
          player: authorityKeypair.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: authorityATA,
          vault: vaultPDA,
          seedVault: seedVaultPDA,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .signers([authorityKeypair])
        .rpc();
    }
    const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
    await program.methods
      .startRound()
      .accountsStrict({
        caller: authorityKeypair.publicKey,
        gameState: gameStatePDA,
        tokenMint,
        vault: vaultPDA,
        seedVault: seedVaultPDA,
        roundStats,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([authorityKeypair])
      .rpc();
  }

  // Settle whatever active round is in flight so a fresh one can be started
  // cleanly. Handles two incoming states:
  //   • active + live (or no entries yet): decay the timer to the 5s floor
  //     with rapid entries, wait for expiry, then claim.
  //   • active + ALREADY expired: a prior test may have waited out the
  //     deadline and then had its claim revert (e.g. an adversarial
  //     PoolRecipientMismatch), leaving the round active past its deadline.
  //     enter_round would reject with RoundExpired, so skip the entry loop
  //     and claim directly.
  async function settleActiveRound() {
    let gs = await program.account.gameState.fetch(gameStatePDA);
    if (!gs.isActive) return;
    const now = await currentBlockTime();
    const alreadyExpired =
      gs.deadline.toNumber() > 0 && gs.deadline.toNumber() < now;
    if (!alreadyExpired) {
      const players = [
        { kp: player1, ata: player1ATA },
        { kp: player2, ata: player2ATA },
        { kp: player3, ata: player3ATA },
      ];
      const ec = gs.entryCount.toNumber();
      const target = ec + 34; // enough to reach the 5s timer floor
      for (let i = ec; i < target; i++) {
        const p = players[i % 3];
        await enterRound(p.kp, p.ata);
      }
      await waitForExpiry();
      gs = await program.account.gameState.fetch(gameStatePDA);
    }
    const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
    const rs = await program.account.roundStats.fetch(roundStats);
    const eligible = computeEligible(rs.top as any, gs.lastBuyer);
    await claimWithPool(
      gameStatePDA,
      gs.lastBuyer,
      eligible.map((e) => ata(e.player))
    );
  }

  async function fetchTxWithRetry(sig: string) {
    for (let i = 0; i < 6; i++) {
      const tx = await connection.getTransaction(sig, {
        commitment: "confirmed",
        maxSupportedTransactionVersion: 0,
      });
      if (tx) return tx;
      await sleep(1000);
    }
    throw new Error("transaction not found: " + sig);
  }

  // ── initialize_game ───────────────────────────────────────────────────

  describe("initialize_game", () => {
    it("initializes correctly (no house wallet in state)", async () => {
      await program.methods
        .initializeGame()
        .accountsStrict({
          authority: authorityKeypair.publicKey,
          tokenMint,
          gameState: gameStatePDA,
          vault: vaultPDA,
          seedVault: seedVaultPDA,
          systemProgram: SystemProgram.programId,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          rent: SYSVAR_RENT_PUBKEY,
        })
        .signers([authorityKeypair])
        .rpc();

      const gs = await program.account.gameState.fetch(gameStatePDA);
      expect(gs.operatorPrimary.toBase58()).to.equal(
        authorityKeypair.publicKey.toBase58()
      );
      expect(gs.tokenMint.toBase58()).to.equal(tokenMint.toBase58());
      expect(gs.vault.toBase58()).to.equal(vaultPDA.toBase58());
      expect(gs.seedVault.toBase58()).to.equal(seedVaultPDA.toBase58());
      expect(gs.lastBuyer.toBase58()).to.equal(PublicKey.default.toBase58());
      expect(gs.deadline.toNumber()).to.equal(0);
      expect(gs.potAmount.toNumber()).to.equal(0);
      expect(gs.seedAmount.toNumber()).to.equal(0);
      expect(gs.entryCount.toNumber()).to.equal(0);
      expect(gs.round.toNumber()).to.equal(1);
      expect(gs.minBuy.toNumber()).to.equal(MIN_BUY);
      expect(gs.isActive).to.equal(false);
      expect(gs.bump).to.equal(gameStateBump);
    });

    it("fails if called again (PDA exists)", async () => {
      try {
        await program.methods
          .initializeGame()
          .accountsStrict({
            authority: authorityKeypair.publicKey,
            tokenMint,
            gameState: gameStatePDA,
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            systemProgram: SystemProgram.programId,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            rent: SYSVAR_RENT_PUBKEY,
          })
          .signers([authorityKeypair])
          .rpc();
        expect.fail("Should fail");
      } catch (err) {
        expect(err).to.exist;
      }
    });

    it("fails with wrong authority", async () => {
      try {
        await program.methods
          .initializeGame()
          .accountsStrict({
            authority: player1.publicKey,
            tokenMint,
            gameState: gameStatePDA,
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            systemProgram: SystemProgram.programId,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            rent: SYSVAR_RENT_PUBKEY,
          })
          .signers([player1])
          .rpc();
        expect.fail("Should fail");
      } catch (err) {
        expect(err).to.exist;
      }
    });
  });

  // ── deposit ───────────────────────────────────────────────────────────

  describe("deposit (pre-round seeding)", () => {
    it("deposits to seed_vault when inactive", async () => {
      await program.methods
        .deposit(new BN(MIN_BUY * 5))
        .accountsStrict({
          player: authorityKeypair.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: authorityATA,
          vault: vaultPDA,
          seedVault: seedVaultPDA,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .signers([authorityKeypair])
        .rpc();

      const gs = await program.account.gameState.fetch(gameStatePDA);
      expect(gs.seedAmount.toNumber()).to.equal(MIN_BUY * 5);
      expect(gs.potAmount.toNumber()).to.equal(0);
    });

    it("fails with zero amount", async () => {
      try {
        await program.methods
          .deposit(new BN(0))
          .accountsStrict({
            player: authorityKeypair.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            playerTokenAccount: authorityATA,
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
          })
          .signers([authorityKeypair])
          .rpc();
        expect.fail("Should fail");
      } catch (err: any) {
        expect(err.toString()).to.include("InvalidAmount");
      }
    });

    it("multiple deposits accumulate", async () => {
      await program.methods
        .deposit(new BN(MIN_BUY))
        .accountsStrict({
          player: player1.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player1ATA,
          vault: vaultPDA,
          seedVault: seedVaultPDA,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .signers([player1])
        .rpc();
      expect(
        (
          await program.account.gameState.fetch(gameStatePDA)
        ).seedAmount.toNumber()
      ).to.equal(MIN_BUY * 6);
    });

    it("rejects a mismatched token mint account", async () => {
      try {
        await program.methods
          .deposit(new BN(MIN_BUY))
          .accountsStrict({
            player: player1.publicKey,
            gameState: gameStatePDA,
            tokenMint: altMint,
            playerTokenAccount: player1ATA,
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
          })
          .signers([player1])
          .rpc();
        expect.fail("Should fail");
      } catch (err: any) {
        expect(err.toString()).to.include("InvalidMint");
      }
    });

    it("rejects a non-canonical seed vault", async () => {
      try {
        await program.methods
          .deposit(new BN(MIN_BUY))
          .accountsStrict({
            player: player1.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            playerTokenAccount: player1ATA,
            vault: vaultPDA,
            seedVault: authorityATA,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
          })
          .signers([player1])
          .rpc();
        expect.fail("Should fail");
      } catch (err: any) {
        // Anchor checks the `seeds = ...` constraint before the custom
        // `InvalidSeedVault` constraint on the same account, so the raised
        // error is `ConstraintSeeds` (or a seed-mismatch equivalent).
        // Either signals the rejection is working correctly.
        const msg = err.toString();
        expect(msg).to.satisfy((s: string) =>
          s.includes("InvalidSeedVault") ||
          s.includes("ConstraintSeeds") ||
          s.includes("seed_vault"),
        );
      }
    });
  });

  // ── start_round ───────────────────────────────────────────────────────

  describe("start_round", () => {
    it("starts round 1", async () => {
      const gsBefore = await program.account.gameState.fetch(gameStatePDA);
      const preSeed = gsBefore.seedAmount.toNumber();
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      await program.methods
        .startRound()
        .accountsStrict({
          caller: authorityKeypair.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          vault: vaultPDA,
          seedVault: seedVaultPDA,
          roundStats,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([authorityKeypair])
        .rpc();

      const gs = await program.account.gameState.fetch(gameStatePDA);
      const potAfter = gs.potAmount.toNumber();
      expect(gs.isActive).to.equal(true);
      expect(potAfter).to.equal(preSeed - Number(gsBefore.minBuy));
      expect(gs.seedAmount.toNumber()).to.equal(Number(gsBefore.minBuy));

      // Seed floor retained + RoundStats initialized for the new round.
      const seedAfter = (
        await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID)
      ).amount;
      expect(Number(seedAfter)).to.equal(Number(gsBefore.minBuy));
      expect(Number(potAfter)).to.equal(Number(preSeed) - Number(gsBefore.minBuy));
      const rs = await program.account.roundStats.fetch(roundStats);
      expect(rs.round.toNumber()).to.equal(gsBefore.round.toNumber());
      expect(rs.lastEntryTs.toNumber()).to.equal(0);
    });

    it("fails if already active", async () => {
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      try {
        await program.methods
          .startRound()
          .accountsStrict({
            caller: authorityKeypair.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            roundStats,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([authorityKeypair])
          .rpc();
        expect.fail("Should fail");
      } catch (err: any) {
        expect(err.toString()).to.include("RoundAlreadyActive");
      }
    });

    it("rejects unauthorized callers", async () => {
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      try {
        await program.methods
          .startRound()
          .accountsStrict({
            caller: player1.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            roundStats,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([player1])
          .rpc();
        expect.fail("Should fail");
      } catch (err: any) {
        expect(err.toString()).to.include("UnauthorizedRoundStarter");
      }
    });

    it("rejects a non-canonical vault account", async () => {
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      try {
        await program.methods
          .startRound()
          .accountsStrict({
            caller: authorityKeypair.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            vault: authorityATA,
            seedVault: seedVaultPDA,
            roundStats,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([authorityKeypair])
          .rpc();
        expect.fail("Should fail");
      } catch (err: any) {
        // Same seeds-before-custom-constraint ordering as the
        // seed-vault case above.
        const msg = err.toString();
        expect(msg).to.satisfy((s: string) =>
          s.includes("InvalidVault") ||
          s.includes("ConstraintSeeds") ||
          s.includes("vault"),
        );
      }
    });
  });

  // ── enter_round ───────────────────────────────────────────────────────

  describe("enter_round", () => {
    it("first entry sets deadline to now + 180", async () => {
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      await program.methods
        .enterRound()
        .accountsStrict({
          player: player1.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player1ATA,
          vault: vaultPDA,
          roundStats,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .signers([player1])
        .rpc();

      const gs = await program.account.gameState.fetch(gameStatePDA);
      expect(gs.lastBuyer.toBase58()).to.equal(player1.publicKey.toBase58());
      expect(gs.entryCount.toNumber()).to.equal(1);
      const slot = await connection.getSlot();
      const bt = await connection.getBlockTime(slot);
      expect(gs.deadline.toNumber()).to.be.approximately(
        bt! + BASE_TIME_EXTENSION,
        5
      );
    });

    it("second entry updates last_buyer", async () => {
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      await program.methods
        .enterRound()
        .accountsStrict({
          player: player2.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player2ATA,
          vault: vaultPDA,
          roundStats,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .signers([player2])
        .rpc();
      const gs = await program.account.gameState.fetch(gameStatePDA);
      expect(gs.lastBuyer.toBase58()).to.equal(player2.publicKey.toBase58());
      expect(gs.entryCount.toNumber()).to.equal(2);
    });

    it("third entry works", async () => {
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      await program.methods
        .enterRound()
        .accountsStrict({
          player: player3.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player3ATA,
          vault: vaultPDA,
          roundStats,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .signers([player3])
        .rpc();
      expect(
        (
          await program.account.gameState.fetch(gameStatePDA)
        ).entryCount.toNumber()
      ).to.equal(3);
    });

    it("pot matches vault balance", async () => {
      const gs = await program.account.gameState.fetch(gameStatePDA);
      const vault = await getAccount(connection, vaultPDA, undefined, TOKEN_2022_PROGRAM_ID);
      expect(Number(vault.amount)).to.equal(MIN_BUY * 8); // 6 seed - 1 floor + 3 entries
      expect(gs.potAmount.toNumber()).to.equal(Number(vault.amount));
    });

    it("same player can re-enter", async () => {
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      await program.methods
        .enterRound()
        .accountsStrict({
          player: player1.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player1ATA,
          vault: vaultPDA,
          roundStats,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .signers([player1])
        .rpc();
      expect(
        (
          await program.account.gameState.fetch(gameStatePDA)
        ).entryCount.toNumber()
      ).to.equal(4);
    });

    it("credits outgoing holder cumulative held-time to the board", async () => {
      const [gs] = findGameStatePDA(program.programId, tokenMint);
      const [roundStats] = findRoundStatsPDA(program.programId, gs);
      const base = { gameState: gs, tokenMint,
        vault: findVaultPDA(program.programId, gs)[0], roundStats,
        tokenProgram: TOKEN_2022_PROGRAM_ID };
      const enter = (who: Keypair, ata: PublicKey) => program.methods.enterRound().accounts({
        ...base, player: who.publicKey, playerTokenAccount: ata,
      } as any).signers([who]).rpc();
      await enter(player1, player1ATA);            // p1 takes throne (no credit yet)
      await sleep(2000);
      await enter(player2, player2ATA);            // credits p1 (~2s)
      await sleep(2000);
      await enter(player1, player1ATA);            // credits p2 (~2s); p1 back on throne
      const rs = await program.account.roundStats.fetch(roundStats);
      const p1 = rs.top.find((e) => e.player.equals(player1.publicKey));
      const p2 = rs.top.find((e) => e.player.equals(player2.publicKey));
      expect(p1.heldSeconds.toNumber()).to.be.greaterThan(0);
      expect(p2.heldSeconds.toNumber()).to.be.greaterThan(0);
      // no duplicate pubkeys in the board
      const nonEmpty = rs.top.filter((e) => !e.player.equals(PublicKey.default));
      const uniq = new Set(nonEmpty.map((e) => e.player.toBase58()));
      expect(uniq.size).to.equal(nonEmpty.length);
    }).timeout(30000);
  });

  // ── deposit mid-round ─────────────────────────────────────────────────

  describe("deposit (mid-round pot boost)", () => {
    it("deposits to vault when active", async () => {
      const potBefore = (
        await program.account.gameState.fetch(gameStatePDA)
      ).potAmount.toNumber();
      await program.methods
        .deposit(new BN(MIN_BUY * 2))
        .accountsStrict({
          player: player1.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player1ATA,
          vault: vaultPDA,
          seedVault: seedVaultPDA,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .signers([player1])
        .rpc();
      const gs = await program.account.gameState.fetch(gameStatePDA);
      expect(gs.potAmount.toNumber()).to.equal(potBefore + MIN_BUY * 2);
      expect(gs.seedAmount.toNumber()).to.equal(MIN_BUY); // floor retained from start_round
    });
  });

  // ── claim_pot error cases ─────────────────────────────────────────────

  describe("claim_pot (error cases)", () => {
    it("fails if not expired", async () => {
      const gs = await program.account.gameState.fetch(gameStatePDA);
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      try {
        await program.methods
          .claimPot()
          .accountsStrict({
            caller: cranker.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            winner: gs.lastBuyer,
            winnerTokenAccount: getAssociatedTokenAddressSync(
              tokenMint,
              gs.lastBuyer,
              false,
              TOKEN_2022_PROGRAM_ID),
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            roundStats,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([cranker])
          .rpc();
        expect.fail("Should fail");
      } catch (err: any) {
        expect(err.toString()).to.include("RoundNotExpired");
      }
    });

    it("fails with wrong winner", async () => {
      const gs = await program.account.gameState.fetch(gameStatePDA);
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      const fake = player2.publicKey;
      if (gs.lastBuyer.equals(fake)) return;
      try {
        await program.methods
          .claimPot()
          .accountsStrict({
            caller: cranker.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            winner: fake,
            winnerTokenAccount: getAssociatedTokenAddressSync(tokenMint, fake,
              false,
              TOKEN_2022_PROGRAM_ID),
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            roundStats,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([cranker])
          .rpc();
        expect.fail("Should fail");
      } catch (err: any) {
        expect(err.toString()).to.include("InvalidWinner");
      }
    });
  });

  // ── Full round 1 claim verification ───────────────────────────────────

  describe("full round 1 claim", () => {
    let winnerBalanceBefore: bigint;
    let seedBeforeClaim = 0;

    it("add entries to decay the timer to the 5s floor", async () => {
      const current = (
        await program.account.gameState.fetch(gameStatePDA)
      ).entryCount.toNumber();
      const players = [
        { kp: player1, ata: player1ATA },
        { kp: player2, ata: player2ATA },
        { kp: player3, ata: player3ATA },
      ];
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      for (let i = 0; i < 150 - current; i++) {
        const p = players[i % 3];
        await program.methods
          .enterRound()
          .accountsStrict({
            player: p.kp.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            playerTokenAccount: p.ata,
            vault: vaultPDA,
            roundStats,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
          })
          .signers([p.kp])
          .rpc();
      }
      expect(
        (
          await program.account.gameState.fetch(gameStatePDA)
        ).entryCount.toNumber()
      ).to.equal(150);
    });

    it("one more entry → 5s floor timer, record state", async () => {
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      await program.methods
        .enterRound()
        .accountsStrict({
          player: player1.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player1ATA,
          vault: vaultPDA,
          roundStats,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .signers([player1])
        .rpc();
      expect(
        (
          await program.account.gameState.fetch(gameStatePDA)
        ).entryCount.toNumber()
      ).to.equal(151);

      winnerBalanceBefore = (await getAccount(connection, player1ATA, undefined, TOKEN_2022_PROGRAM_ID)).amount;
      seedBeforeClaim = Number(
        (await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
    });

    it("wait for expiry", async () => {
      console.log("    Waiting 35s for timer expiry...");
      await sleep(35000);
      const gs = await program.account.gameState.fetch(gameStatePDA);
      const slot = await connection.getSlot();
      const bt = await connection.getBlockTime(slot);
      expect(bt!).to.be.greaterThan(gs.deadline.toNumber());
    }).timeout(60000);

    it("claim_pot: 60% winner, 20% pool, 10% seed(+dust), 10% burn", async () => {
      const gs = await program.account.gameState.fetch(gameStatePDA);
      const winner = gs.lastBuyer;
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      const rs = await program.account.roundStats.fetch(roundStats);
      const eligible = computeEligible(rs.top as any, winner);
      const eligibleAtas = eligible.map((e) => ata(e.player));
      expect(
        eligible.length,
        "round 1 should have eligible non-winner holders"
      ).to.be.at.least(1);

      const vaultBal = Number(
        (await getAccount(connection, vaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const supplyBefore = (
        await getMint(connection, tokenMint, undefined, TOKEN_2022_PROGRAM_ID)
      ).supply;
      const expectedWinner = Math.floor((vaultBal * WINNER_FEE_BPS) / 10000);
      const expectedBurn = Math.floor((vaultBal * BURN_FEE_BPS) / 10000);
      const poolCut = (BigInt(vaultBal) * BigInt(POOL_FEE_BPS)) / 10000n;
      const denom = eligible.reduce(
        (acc, e) => acc + BigInt(e.heldSeconds.toString()),
        0n
      );

      const winnerATA = ata(winner);
      // Snapshot recipient balances right before the claim.
      const recipBefore: number[] = [];
      for (const a of eligibleAtas) {
        recipBefore.push(
          Number(
            (await getAccount(connection, a, undefined, TOKEN_2022_PROGRAM_ID)).amount
          )
        );
      }

      // Cranker (not winner) claims and distributes the pool. permissionless
      await claimWithPool(gameStatePDA, winner, eligibleAtas);

      // Verify state reset
      const newGs = await program.account.gameState.fetch(gameStatePDA);
      expect(newGs.isActive).to.equal(false);
      expect(newGs.round.toNumber()).to.equal(2);
      expect(newGs.potAmount.toNumber()).to.equal(0);
      expect(newGs.entryCount.toNumber()).to.equal(0);

      // Verify winner payout (60%)
      const winnerAfter = Number(
        (await getAccount(connection, winnerATA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const winnerReceived = winnerAfter - Number(winnerBalanceBefore);
      expect(winnerReceived).to.equal(expectedWinner);

      // Verify pool (20%): each eligible ATA got floor(pool_cut * held_i / denom)
      let poolDistributed = 0n;
      for (let i = 0; i < eligibleAtas.length; i++) {
        const share = (poolCut * BigInt(eligible[i].heldSeconds.toString())) / denom;
        poolDistributed += share;
        const after = Number(
          (await getAccount(connection, eligibleAtas[i], undefined, TOKEN_2022_PROGRAM_ID))
            .amount
        );
        expect(after - recipBefore[i], `pool share recipient ${i}`).to.equal(
          Number(share)
        );
      }

      // Verify seed (10% + rounding dust + any undistributed pool)
      const expectedSeed =
        vaultBal - expectedWinner - expectedBurn - Number(poolDistributed);
      const seedVaultBal = Number(
        (await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      expect(seedVaultBal).to.equal(seedBeforeClaim + expectedSeed);
      expect(newGs.seedAmount.toNumber()).to.equal(seedBeforeClaim + expectedSeed);

      // Verify vault is empty
      expect(Number((await getAccount(connection, vaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount)).to.equal(
        0
      );

      // Burn reduced supply by exactly burn_cut.
      const supplyAfter = (
        await getMint(connection, tokenMint, undefined, TOKEN_2022_PROGRAM_ID)
      ).supply;
      expect(Number(supplyBefore - supplyAfter)).to.equal(expectedBurn);

      // Everything adds up: winner + pool + seed delta + burn = vault.
      expect(
        winnerReceived +
          Number(poolDistributed) +
          (seedVaultBal - seedBeforeClaim) +
          expectedBurn
      ).to.equal(vaultBal);

      console.log(`    Vault: ${vaultBal}`);
      console.log(`    Winner (60%): ${winnerReceived}`);
      console.log(`    Pool   (20%): ${poolDistributed} across ${eligible.length}`);
      console.log(`    Seed   (10%): ${seedVaultBal - seedBeforeClaim}`);
      console.log(`    Burn   (10%): ${expectedBurn}`);
    });
  });

  // ── Round 2 from seed ─────────────────────────────────────────────────

  describe("round 2 from seed", () => {
    it("starts round 2 with seed from round 1", async () => {
      const gs = await program.account.gameState.fetch(gameStatePDA);
      expect(gs.isActive).to.equal(false);
      const seedBefore = gs.seedAmount.toNumber();
      expect(seedBefore).to.be.greaterThan(0);
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);

      await program.methods
        .startRound()
        .accountsStrict({
          caller: authorityKeypair.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          vault: vaultPDA,
          seedVault: seedVaultPDA,
          roundStats,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([authorityKeypair])
        .rpc();

      const newGs = await program.account.gameState.fetch(gameStatePDA);
      expect(newGs.isActive).to.equal(true);
      expect(newGs.round.toNumber()).to.equal(2);
      expect(newGs.potAmount.toNumber()).to.equal(seedBefore - Number(gs.minBuy));
    });

    it("play round 2, claim, verify totals", async () => {
      const players = [
        { kp: player1, ata: player1ATA },
        { kp: player2, ata: player2ATA },
        { kp: player3, ata: player3ATA },
      ];
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      for (let i = 0; i < 151; i++) {
        const p = players[i % 3];
        await program.methods
          .enterRound()
          .accountsStrict({
            player: p.kp.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            playerTokenAccount: p.ata,
            vault: vaultPDA,
            roundStats,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
          })
          .signers([p.kp])
          .rpc();
      }

      const gs = await program.account.gameState.fetch(gameStatePDA);
      const lastBuyer = gs.lastBuyer;
      const supplyBefore = (await getMint(connection, tokenMint, undefined, TOKEN_2022_PROGRAM_ID)).supply;
      const vaultBal = Number((await getAccount(connection, vaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount);
      const seedBefore = Number(
        (await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );

      console.log("    Waiting 35s for round 2 expiry...");
      await sleep(35000);

      // Eligible pool recipients for round 2 (winner excluded).
      const rs = await program.account.roundStats.fetch(roundStats);
      const eligible = computeEligible(rs.top as any, lastBuyer);
      const eligibleAtas = eligible.map((e) => ata(e.player));
      const poolCut = (BigInt(vaultBal) * BigInt(POOL_FEE_BPS)) / 10000n;
      const denom = eligible.reduce(
        (acc, e) => acc + BigInt(e.heldSeconds.toString()),
        0n
      );

      const winnerATA = getAssociatedTokenAddressSync(tokenMint, lastBuyer,
              false,
              TOKEN_2022_PROGRAM_ID);
      const winnerBefore = Number(
        (await getAccount(connection, winnerATA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const recipBefore: number[] = [];
      for (const a of eligibleAtas) {
        recipBefore.push(
          Number(
            (await getAccount(connection, a, undefined, TOKEN_2022_PROGRAM_ID)).amount
          )
        );
      }

      await claimWithPool(gameStatePDA, lastBuyer, eligibleAtas);

      const finalGs = await program.account.gameState.fetch(gameStatePDA);
      expect(finalGs.round.toNumber()).to.equal(3);
      expect(finalGs.isActive).to.equal(false);

      // Supply dropped by the burn_cut (10% of the vault, floored).
      const supplyAfter = (await getMint(connection, tokenMint, undefined, TOKEN_2022_PROGRAM_ID)).supply;
      const expectedBurn = Math.floor((vaultBal * BURN_FEE_BPS) / 10000);
      expect(Number(supplyBefore - supplyAfter)).to.equal(expectedBurn);

      // Each eligible ATA got its held-time share of the pool.
      let poolDistributed = 0n;
      for (let i = 0; i < eligibleAtas.length; i++) {
        const share = (poolCut * BigInt(eligible[i].heldSeconds.toString())) / denom;
        poolDistributed += share;
        const after = Number(
          (await getAccount(connection, eligibleAtas[i], undefined, TOKEN_2022_PROGRAM_ID))
            .amount
        );
        expect(after - recipBefore[i], `round2 pool recipient ${i}`).to.equal(
          Number(share)
        );
      }

      // Full pot = winner + pool + seed delta + burn (everything accounted for)
      const winnerAfter = Number(
        (await getAccount(connection, winnerATA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const seedAfter = Number(
        (await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const winnerDelta = winnerAfter - winnerBefore;
      const seedDelta = seedAfter - seedBefore;
      expect(
        winnerDelta + Number(poolDistributed) + seedDelta + expectedBurn
      ).to.equal(vaultBal);

      console.log(
        `    Round 2 winner ${winnerDelta}, pool ${poolDistributed}, seed ${seedDelta}`
      );
    }).timeout(180000);
  });

  // ── Security: wrong token account owner ───────────────────────────────

  describe("security: wrong token account owner", () => {
    it("enter_round rejects mismatched player/token account", async () => {
      const gs = await program.account.gameState.fetch(gameStatePDA);
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      if (!gs.isActive) {
        const seedBal = Number(
          (await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
        );
        if (seedBal < MIN_BUY) {
          await program.methods
            .deposit(new BN(MIN_BUY))
            .accountsStrict({
              player: authorityKeypair.publicKey,
              gameState: gameStatePDA,
              tokenMint,
              playerTokenAccount: authorityATA,
              vault: vaultPDA,
              seedVault: seedVaultPDA,
              tokenProgram: TOKEN_2022_PROGRAM_ID,
            })
            .signers([authorityKeypair])
            .rpc();
        }
        await program.methods
          .startRound()
          .accountsStrict({
            caller: authorityKeypair.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            roundStats,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([authorityKeypair])
          .rpc();
      }

      try {
        await program.methods
          .enterRound()
          .accountsStrict({
            player: player1.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            playerTokenAccount: player2ATA,
            vault: vaultPDA,
            roundStats,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
          })
          .signers([player1])
          .rpc();
        expect.fail("Should reject");
      } catch (err: any) {
        expect(err.toString()).to.include("InvalidTokenAccountOwner");
      }
    });
  });

  describe("claim_pot security and payout edge cases", () => {
    // Un-skipped: this used to require ~45 entries before a flat 35s sleep
    // would land an expired deadline (several minutes). Since the faster
    // timer (BASE_TIME_EXTENSION=180s, DECAY_RATE_BPS=12%) landed, decaying
    // to the 5s floor takes ~29-34 rapid entries — the same decay-loop +
    // waitForExpiry() pattern already used throughout this file (e.g.
    // "zero eligible denominator" below). player4 is the sole entrant, so
    // it's both winner and excluded from eligible_top5 (pool denom == 0),
    // matching the existing remainingAccounts([]) call below.
    it("claim_pot creates the winner ATA when missing (init_if_needed)", async () => {
      await settleActiveRound();
      await ensureSeedAndStart();

      // player4 enters with a non-ATA token account (player4TokenAccount
      // was created with createAccount, not createAssociatedTokenAccount),
      // so player4's canonical ATA does not exist yet. player4 is the ONLY
      // entrant this round (self-buys decay the timer to the 5s floor
      // quickly instead of waiting out one real 180s single-entry
      // deadline), so player4 is both winner and excluded from
      // eligible_top5 -> pool denominator is zero -> claim_pot is called
      // with an empty remaining_accounts list. The contract's
      // init_if_needed on winner_token_account must create the ATA and
      // pay the winner in the same transaction.
      let gs = await program.account.gameState.fetch(gameStatePDA);
      const ec = gs.entryCount.toNumber();
      const target = ec + 34; // decay to the 5s timer floor
      for (let i = ec; i < target; i++) {
        await enterRound(player4, player4TokenAccount);
      }
      await waitForExpiry();

      const freshWinnerAta = ata(player4.publicKey);
      expect(
        await connection.getAccountInfo(freshWinnerAta),
        "winner ATA must not exist before claim_pot"
      ).to.equal(null);

      gs = await program.account.gameState.fetch(gameStatePDA);
      expect(gs.lastBuyer.toBase58()).to.equal(player4.publicKey.toBase58());
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      const rs = await program.account.roundStats.fetch(roundStats);
      const eligible = computeEligible(rs.top as any, gs.lastBuyer);
      expect(eligible.length, "sole entrant must have zero eligible").to.equal(0);

      // claim_pot creates the ATA if missing (init_if_needed) and pays
      // the winner in a single tx.
      await claimWithPool(gameStatePDA, player4.publicKey, []);

      const postClaimWinnerAta = await getAccount(connection, freshWinnerAta, undefined, TOKEN_2022_PROGRAM_ID);
      expect(Number(postClaimWinnerAta.amount)).to.be.greaterThan(0);
    }).timeout(60000);

    it("rejects claim_pot with a mismatched mint account", async () => {
      // Guard against state contamination from prior tests: if the round
      // from the previous test is still active, skip re-seeding and
      // re-starting. This test only needs a fresh active round with an
      // expired deadline, so we also fast-forward via sleep below.
      let gs = await program.account.gameState.fetch(gameStatePDA);
      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      if (!gs.isActive) {
        const seedBal = Number(
          (await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
        );
        if (seedBal < MIN_BUY) {
          await program.methods
            .deposit(new BN(MIN_BUY))
            .accountsStrict({
              player: authorityKeypair.publicKey,
              gameState: gameStatePDA,
              tokenMint,
              playerTokenAccount: authorityATA,
              vault: vaultPDA,
              seedVault: seedVaultPDA,
              tokenProgram: TOKEN_2022_PROGRAM_ID,
            })
            .signers([authorityKeypair])
            .rpc();
        }
        await program.methods
          .startRound()
          .accountsStrict({
            caller: authorityKeypair.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            roundStats,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([authorityKeypair])
          .rpc();
        gs = await program.account.gameState.fetch(gameStatePDA);
      }

      // enter_round if no entries yet this round (deadline not set).
      if (gs.deadline.toNumber() === 0) {
        await program.methods
          .enterRound()
          .accountsStrict({
            player: player1.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            playerTokenAccount: player1ATA,
            vault: vaultPDA,
            roundStats,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
          })
          .signers([player1])
          .rpc();
      }

      await sleep(35000);

      const winnerAta = getAssociatedTokenAddressSync(
        tokenMint,
        player1.publicKey,
              false,
              TOKEN_2022_PROGRAM_ID);

      try {
        await program.methods
          .claimPot()
          .accountsStrict({
            caller: cranker.publicKey,
            gameState: gameStatePDA,
            tokenMint: altMint,
            winner: player1.publicKey,
            winnerTokenAccount: winnerAta,
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            roundStats,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([cranker])
          .rpc();
        expect.fail("Should fail");
      } catch (err: any) {
        // Two constraints can reject this: the mint mismatch vs
        // game_state.token_mint (InvalidMint), or the ATA derivation
        // on winner_token_account (which derives from the passed
        // token_mint, so altMint -> wrong ATA -> ConstraintAssociated).
        // Anchor runs the associated_token constraint first for
        // init_if_needed accounts; either signals correct rejection.
        const msg = err.toString();
        expect(msg).to.satisfy((s: string) =>
          s.includes("InvalidMint") ||
          s.includes("ConstraintAssociated") ||
          s.includes("ConstraintTokenMint"),
        );
      }
    }).timeout(60000);

    // ── Held-time pool distribution (happy / theft / omission) ──────────
    // One fresh round is built with >=2 non-winner holders that have real
    // held-time. The theft and omission claims revert (no state change), so
    // the happy-path claim settles the SAME round last.
    describe("held-time pool distribution", () => {
      let winner: PublicKey;
      let eligible: { player: PublicKey; heldSeconds: BN }[];
      let eligibleAtas: PublicKey[];
      let vaultBal: number;
      let poolCut: bigint;
      let denom: bigint;
      let seedBeforeClaim: number;
      let claimRound: number;

      before(async () => {
        // Clear any leftover active round, then start a clean one.
        await settleActiveRound();
        await ensureSeedAndStart();

        // Build a board where >=2 non-winner holders accrue real held-time.
        await enterRound(player1, player1ATA); // p1 takes throne (no credit yet)
        await sleep(3000);
        await enterRound(player2, player2ATA); // credits p1 (~3s)
        await sleep(3000);
        await enterRound(player3, player3ATA); // credits p2 (~3s)
        await sleep(3000);

        // Decay the timer to the floor with rapid entries (credits ~0s each),
        // then end on player3 so the winner is deterministic and excluded.
        let gs = await program.account.gameState.fetch(gameStatePDA);
        const players = [
          { kp: player1, ata: player1ATA },
          { kp: player2, ata: player2ATA },
          { kp: player3, ata: player3ATA },
        ];
        const ec = gs.entryCount.toNumber();
        const target = ec + 33;
        for (let i = ec; i < target; i++) {
          const p = players[i % 3];
          await enterRound(p.kp, p.ata);
        }
        await enterRound(player3, player3ATA); // player3 = final buyer = winner
        await waitForExpiry();

        const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
        const rs = await program.account.roundStats.fetch(roundStats);
        gs = await program.account.gameState.fetch(gameStatePDA);
        winner = gs.lastBuyer;
        claimRound = gs.round.toNumber();
        eligible = computeEligible(rs.top as any, winner);
        eligibleAtas = eligible.map((e) => ata(e.player));
        expect(
          eligible.length,
          "need >=2 eligible non-winner holders"
        ).to.be.at.least(2);

        vaultBal = Number(
          (await getAccount(connection, vaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
        );
        poolCut = (BigInt(vaultBal) * BigInt(POOL_FEE_BPS)) / 10000n;
        denom = eligible.reduce(
          (acc, e) => acc + BigInt(e.heldSeconds.toString()),
          0n
        );
        seedBeforeClaim = Number(
          (await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
        );
      }).timeout(180000);

      it("omission: fewer recipients than eligible → PoolRecipientCountMismatch", async () => {
        const short = eligibleAtas.slice(0, eligibleAtas.length - 1);
        try {
          await claimWithPool(gameStatePDA, winner, short);
          expect.fail("should have rejected the short recipient list");
        } catch (e: any) {
          expect(e.toString()).to.match(/PoolRecipientCountMismatch/);
        }
      }).timeout(60000);

      it("theft: attacker account instead of an eligible ATA → PoolRecipientMismatch", async () => {
        // player4TokenAccount is a valid mint account owned by an outsider,
        // NOT the eligible holder's canonical ATA.
        const spoofed = [...eligibleAtas];
        spoofed[0] = player4TokenAccount;
        try {
          await claimWithPool(gameStatePDA, winner, spoofed);
          expect.fail("should have rejected the spoofed recipient");
        } catch (e: any) {
          expect(e.toString()).to.match(/PoolRecipientMismatch/);
        }
      }).timeout(60000);

      it("happy path: each eligible ATA gets its held-time share, winner 60%, emits HeldTimePoolPaid", async () => {
        const winnerAta = ata(winner);
        const winnerBefore = Number(
          (await getAccount(connection, winnerAta, undefined, TOKEN_2022_PROGRAM_ID)).amount
        );
        const recipBefore: number[] = [];
        for (const a of eligibleAtas) {
          recipBefore.push(
            Number(
              (await getAccount(connection, a, undefined, TOKEN_2022_PROGRAM_ID)).amount
            )
          );
        }
        const supplyBefore = (
          await getMint(connection, tokenMint, undefined, TOKEN_2022_PROGRAM_ID)
        ).supply;

        const sig = await claimWithPool(gameStatePDA, winner, eligibleAtas);

        // Each eligible recipient got floor(pool_cut * held_i / denom).
        let poolDistributed = 0n;
        for (let i = 0; i < eligibleAtas.length; i++) {
          const share = (poolCut * BigInt(eligible[i].heldSeconds.toString())) / denom;
          poolDistributed += share;
          const after = Number(
            (await getAccount(connection, eligibleAtas[i], undefined, TOKEN_2022_PROGRAM_ID))
              .amount
          );
          expect(after - recipBefore[i], `recipient ${i} share`).to.equal(
            Number(share)
          );
        }
        expect(Number(poolDistributed), "pool must actually pay out").to.be.greaterThan(0);

        // Winner got exactly 60%.
        const expectedWinner = Math.floor((vaultBal * WINNER_FEE_BPS) / 10000);
        const winnerAfter = Number(
          (await getAccount(connection, winnerAta, undefined, TOKEN_2022_PROGRAM_ID)).amount
        );
        expect(winnerAfter - winnerBefore).to.equal(expectedWinner);

        // Burn reduced supply by exactly 10%.
        const expectedBurn = Math.floor((vaultBal * BURN_FEE_BPS) / 10000);
        const supplyAfter = (
          await getMint(connection, tokenMint, undefined, TOKEN_2022_PROGRAM_ID)
        ).supply;
        expect(Number(supplyBefore - supplyAfter)).to.equal(expectedBurn);

        // Seed absorbed the remainder; vault fully drained.
        const expectedSeed =
          vaultBal - expectedWinner - expectedBurn - Number(poolDistributed);
        const seedAfter = Number(
          (await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
        );
        expect(seedAfter - seedBeforeClaim).to.equal(expectedSeed);
        expect(
          Number((await getAccount(connection, vaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount)
        ).to.equal(0);

        // Everything accounted for.
        expect(
          expectedWinner + Number(poolDistributed) + expectedSeed + expectedBurn
        ).to.equal(vaultBal);

        // Round advanced.
        const finalGs = await program.account.gameState.fetch(gameStatePDA);
        expect(finalGs.isActive).to.equal(false);
        expect(finalGs.round.toNumber()).to.equal(claimRound + 1);

        // HeldTimePoolPaid carries the holder WALLET (not the ATA) as `player`.
        const tx = await fetchTxWithRetry(sig);
        const parser = new anchor.EventParser(program.programId, program.coder);
        const events = [...parser.parseLogs(tx.meta!.logMessages!)];
        const poolEvents = events.filter(
          (e) => e.name.toLowerCase() === "heldtimepoolpaid"
        );
        expect(poolEvents.length, "HeldTimePoolPaid events").to.be.at.least(1);
        const match = poolEvents.find((e) =>
          (e.data.player as PublicKey).equals(eligible[0].player)
        );
        expect(match, "event for eligible[0] wallet").to.exist;
        expect((match!.data.recipientAta as PublicKey).toBase58()).to.equal(
          eligibleAtas[0].toBase58()
        );

        console.log(
          `    Pool paid ${poolDistributed} to ${eligible.length} holders; winner ${expectedWinner}`
        );
      }).timeout(60000);
    });
  });

  // ── Held-time pool adversarial (B1) ────────────────────────────────────
  // Remaining edge cases not covered by the A5 happy/theft/omission suite
  // above. On-chain tie-ordering is intentionally NOT tested here (forcing
  // exactly-equal held_seconds via real wall-clock Clock::get() is
  // unreliable); determinism of the held-desc/pubkey-asc sort is covered by
  // the A2 Rust unit test `eligible_top5_sorts_excludes_winner_and_ties_by_pubkey`
  // and the D3 backend comparator unit test. Genuinely-uninitialized/stale
  // RoundStats is likewise not reachable in-flow post-upgrade (start_round
  // always creates it fresh); that branch is covered by the pure
  // `eligible_top5` empty-board unit test and by the Phase E devnet
  // rehearsal (deploy over a snapshot with an active round but no
  // RoundStats, then settle).
  describe("held-time pool adversarial", () => {
    it("non-ATA recipient owned by the right player → PoolRecipientMismatch", async () => {
      // Build a round with >=1 eligible non-winner holder.
      await settleActiveRound();
      await ensureSeedAndStart();

      await enterRound(player1, player1ATA); // p1 takes throne (no credit yet)
      await sleep(3000);
      await enterRound(player2, player2ATA); // credits p1 (~3s)
      await sleep(3000);
      await enterRound(player3, player3ATA); // credits p2 (~3s)

      let gs = await program.account.gameState.fetch(gameStatePDA);
      const players = [
        { kp: player1, ata: player1ATA },
        { kp: player2, ata: player2ATA },
        { kp: player3, ata: player3ATA },
      ];
      const ec = gs.entryCount.toNumber();
      const target = ec + 33; // decay to the 5s timer floor
      for (let i = ec; i < target; i++) {
        const p = players[i % 3];
        await enterRound(p.kp, p.ata);
      }
      await enterRound(player3, player3ATA); // player3 = final buyer = winner
      await waitForExpiry();

      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      const rs = await program.account.roundStats.fetch(roundStats);
      gs = await program.account.gameState.fetch(gameStatePDA);
      const winner = gs.lastBuyer;
      const eligible = computeEligible(rs.top as any, winner);
      expect(eligible.length, "need >=1 eligible holder").to.be.at.least(1);
      const eligibleAtas = eligible.map((e) => ata(e.player));

      // Non-ATA token account owned by the FIRST eligible holder: same
      // owner as their canonical ATA, but a different address. The
      // contract validates the exact ATA address (derived on-chain via
      // get_associated_token_address_with_program_id), not just token
      // account ownership, so this must still be rejected.
      const spoofedOwner = eligible[0].player;
      const nonAtaAccount = await createAccount(
        connection,
        cranker,
        tokenMint,
        spoofedOwner,
        undefined,
        undefined,
        TOKEN_2022_PROGRAM_ID
      );
      const spoofedRecipients = [...eligibleAtas];
      spoofedRecipients[0] = nonAtaAccount;

      try {
        await claimWithPool(gameStatePDA, winner, spoofedRecipients);
        expect.fail("should have rejected the non-ATA recipient");
      } catch (e: any) {
        expect(e.toString()).to.match(/PoolRecipientMismatch/);
      }
    }).timeout(60000);

    it("zero eligible denominator: single-entrant round → pool rolls to seed, winner gets 60%, vault drains", async () => {
      // The previous test's claim reverted (no state change persists past
      // a require! failure), so settle defensively before starting clean.
      await settleActiveRound();
      await ensureSeedAndStart();

      // Only ONE distinct player ever enters this round. Repeated self-buys
      // decay the timer to the 5s floor (fast) instead of waiting out a
      // real 180s single-entry deadline. eligible_top5 always drops board
      // entries where `player == winner`, so no matter how much held-time
      // player1 accrues crediting themself out, the eligible denominator is
      // zero — this is the real single-entrant degradation path, reached
      // quickly instead of via one lone 180s-deadline entry.
      let gs = await program.account.gameState.fetch(gameStatePDA);
      const ec = gs.entryCount.toNumber();
      const target = ec + 34;
      for (let i = ec; i < target; i++) {
        await enterRound(player1, player1ATA);
      }
      await waitForExpiry();

      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      const rs = await program.account.roundStats.fetch(roundStats);
      gs = await program.account.gameState.fetch(gameStatePDA);
      const winner = gs.lastBuyer;
      expect(winner.toBase58()).to.equal(player1.publicKey.toBase58());
      const eligible = computeEligible(rs.top as any, winner);
      expect(eligible.length, "single-entrant round must have zero eligible").to.equal(0);

      const vaultBal = Number(
        (await getAccount(connection, vaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const winnerATA = ata(winner);
      const winnerBefore = Number(
        (await getAccount(connection, winnerATA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const seedBefore = Number(
        (await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const supplyBefore = (
        await getMint(connection, tokenMint, undefined, TOKEN_2022_PROGRAM_ID)
      ).supply;

      // eligible.length == 0 -> claim_pot requires exactly zero remaining accounts.
      await claimWithPool(gameStatePDA, winner, []);

      const expectedWinner = Math.floor((vaultBal * WINNER_FEE_BPS) / 10000);
      const expectedBurn = Math.floor((vaultBal * BURN_FEE_BPS) / 10000);
      // pool_distributed == 0 (denom == 0), so seed absorbs the entire
      // undistributed 20% pool cut plus its usual 10% + rounding dust.
      const expectedSeed = vaultBal - expectedWinner - expectedBurn;

      const winnerAfter = Number(
        (await getAccount(connection, winnerATA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      expect(winnerAfter - winnerBefore).to.equal(expectedWinner);

      const seedAfter = Number(
        (await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      expect(seedAfter - seedBefore).to.equal(expectedSeed);

      const supplyAfter = (
        await getMint(connection, tokenMint, undefined, TOKEN_2022_PROGRAM_ID)
      ).supply;
      expect(Number(supplyBefore - supplyAfter)).to.equal(expectedBurn);

      expect(
        Number((await getAccount(connection, vaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount)
      ).to.equal(0);

      const finalGs = await program.account.gameState.fetch(gameStatePDA);
      expect(finalGs.isActive).to.equal(false);
    }).timeout(60000);

    it("winner on the board: winner occupies a held-time slot but is excluded from the pool", async () => {
      await settleActiveRound();
      await ensureSeedAndStart();

      // player1 takes the throne, gets outbid (credited ~3s onto the
      // board), and later reclaims the throne to become the winner — so
      // player1 ends the round BOTH as the winner AND as a real, nonzero
      // board entry. player2's credit similarly comes from a real sleep,
      // so it stays deterministically nonzero regardless of decay-loop
      // timing.
      await enterRound(player1, player1ATA); // p1 takes throne (no credit yet)
      await sleep(3000);
      await enterRound(player2, player2ATA); // credits p1 (~3s) — p1 now on board
      await sleep(3000);
      await enterRound(player3, player3ATA); // credits p2 (~3s) — p2 now on board

      let gs = await program.account.gameState.fetch(gameStatePDA);
      const players = [
        { kp: player1, ata: player1ATA },
        { kp: player2, ata: player2ATA },
        { kp: player3, ata: player3ATA },
      ];
      const ec = gs.entryCount.toNumber();
      const target = ec + 33; // decay to the 5s timer floor
      for (let i = ec; i < target; i++) {
        const p = players[i % 3];
        await enterRound(p.kp, p.ata);
      }
      await enterRound(player1, player1ATA); // player1 reclaims the throne = winner
      await waitForExpiry();

      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      const rs = await program.account.roundStats.fetch(roundStats);
      gs = await program.account.gameState.fetch(gameStatePDA);
      const winner = gs.lastBuyer;
      expect(winner.toBase58()).to.equal(player1.publicKey.toBase58());

      // Winner genuinely occupies a board slot with real held-time.
      const winnerBoardEntry = rs.top.find((e) => e.player.equals(winner));
      expect(winnerBoardEntry, "winner must be on the board").to.exist;
      expect(winnerBoardEntry!.heldSeconds.toNumber()).to.be.greaterThan(0);

      // Eligible excludes the winner even though they occupy a slot.
      const eligible = computeEligible(rs.top as any, winner);
      expect(eligible.length, "need >=1 eligible non-winner holder").to.be.at.least(1);
      expect(
        eligible.some((e) => e.player.equals(winner)),
        "winner must not appear in the eligible/pool set"
      ).to.equal(false);
      const eligibleAtas = eligible.map((e) => ata(e.player));

      const vaultBal = Number(
        (await getAccount(connection, vaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const poolCut = (BigInt(vaultBal) * BigInt(POOL_FEE_BPS)) / 10000n;
      const denom = eligible.reduce(
        (acc, e) => acc + BigInt(e.heldSeconds.toString()),
        0n
      );

      const winnerATA = ata(winner);
      const winnerBefore = Number(
        (await getAccount(connection, winnerATA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const recipBefore: number[] = [];
      for (const a of eligibleAtas) {
        recipBefore.push(
          Number((await getAccount(connection, a, undefined, TOKEN_2022_PROGRAM_ID)).amount)
        );
      }

      await claimWithPool(gameStatePDA, winner, eligibleAtas);

      // Winner got exactly 60% — no pool share leaked to them despite
      // being on the board.
      const expectedWinner = Math.floor((vaultBal * WINNER_FEE_BPS) / 10000);
      const winnerAfter = Number(
        (await getAccount(connection, winnerATA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      expect(winnerAfter - winnerBefore).to.equal(expectedWinner);

      // Each of the OTHER eligible holders (not the winner) got their
      // held-time share of the 20% pool.
      let poolDistributed = 0n;
      for (let i = 0; i < eligibleAtas.length; i++) {
        const share = (poolCut * BigInt(eligible[i].heldSeconds.toString())) / denom;
        poolDistributed += share;
        const after = Number(
          (await getAccount(connection, eligibleAtas[i], undefined, TOKEN_2022_PROGRAM_ID)).amount
        );
        expect(after - recipBefore[i], `pool recipient ${i}`).to.equal(Number(share));
      }
      expect(Number(poolDistributed), "pool must actually pay out").to.be.greaterThan(0);

      const finalGs = await program.account.gameState.fetch(gameStatePDA);
      expect(finalGs.isActive).to.equal(false);
    }).timeout(60000);

    it("rejects claim_pot with a fake/non-canonical round_stats address (ConstraintSeeds)", async () => {
      // round_stats is pinned in the ClaimPot context via
      // seeds = [b"round_stats", game_state.key().as_ref()], bump on an
      // UncheckedAccount. Anchor validates that seeds constraint while
      // resolving accounts, BEFORE claim_pot's handler body runs — so a
      // bogus/non-canonical address must be rejected with ConstraintSeeds
      // regardless of round/deadline state. Build a genuinely settleable
      // round anyway so this proves rejection in the exact scenario an
      // attacker would target (a real claimable pot), not just an
      // early-exit on an inactive round.
      await settleActiveRound();
      await ensureSeedAndStart();

      let gs = await program.account.gameState.fetch(gameStatePDA);
      const ec = gs.entryCount.toNumber();
      const target = ec + 34; // decay to the 5s timer floor
      for (let i = ec; i < target; i++) {
        await enterRound(player1, player1ATA);
      }
      await waitForExpiry();

      gs = await program.account.gameState.fetch(gameStatePDA);
      const winner = gs.lastBuyer;
      const bogusRoundStats = Keypair.generate().publicKey;

      try {
        await program.methods
          .claimPot()
          .accountsStrict({
            caller: cranker.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            winner,
            winnerTokenAccount: ata(winner),
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            roundStats: bogusRoundStats,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .remainingAccounts([])
          .signers([cranker])
          .rpc();
        expect.fail("should have rejected the non-canonical round_stats address");
      } catch (err: any) {
        expect(err.toString()).to.match(/ConstraintSeeds|2006|seeds constraint/i);
      }

      // The instruction reverted before any state change, so the round is
      // still active/expired and settleable by whatever runs next.
      const gsAfter = await program.account.gameState.fetch(gameStatePDA);
      expect(gsAfter.isActive).to.equal(true);
    }).timeout(60000);
  });

  // ── Timer decay (pure math) ───────────────────────────────────────────

  describe("timer decay formula", () => {
    it("0 entries → 180s", () => {
      expect(calcTimeExtension(0)).to.equal(180);
    });
    it("1 entry → 158s", () => {
      expect(calcTimeExtension(1)).to.equal(158);
    });
    it("20 entries → 10s", () => {
      expect(calcTimeExtension(20)).to.equal(10);
    });
    it("15 entries → 23s (above floor)", () => {
      expect(calcTimeExtension(15)).to.equal(23);
    });
    it("100 entries → 5s (floor)", () => {
      expect(calcTimeExtension(100)).to.equal(5);
    });
    it("150 entries → 5s (floor)", () => {
      expect(calcTimeExtension(150)).to.equal(5);
    });
    it("200+ → still 5s", () => {
      expect(calcTimeExtension(200)).to.equal(5);
    });
    it("never below MIN_TIME_EXTENSION", () => {
      for (let i = 0; i <= 300; i++)
        expect(calcTimeExtension(i)).to.be.at.least(MIN_TIME_EXTENSION);
    });
    it("monotonically decreasing", () => {
      let prev = calcTimeExtension(0);
      for (let i = 1; i <= 200; i++) {
        const c = calcTimeExtension(i);
        expect(c).to.be.at.most(prev);
        prev = c;
      }
    });
  });

  // ── Fee split math ────────────────────────────────────────────────────

  describe("fee split math (60/20/10/10, pool + seed + burn)", () => {
    it("BPS sum to 10000", () => {
      expect(WINNER_FEE_BPS + POOL_FEE_BPS + SEED_FEE_BPS + BURN_FEE_BPS).to.equal(10000);
    });

    it("remainder pattern: winner + pool + burn + seed = bal exactly, all dust → seed", () => {
      for (const bal of [
        1, 3, 7, 11, 100, 999, 10001, 1_000_000_000, 999_999_999_999,
      ]) {
        const winner = Math.floor((bal * WINNER_FEE_BPS) / 10000);
        const burn = Math.floor((bal * BURN_FEE_BPS) / 10000);
        // pool_cut is the 20% budget; the runtime distributes anywhere
        // from 0 (no eligible holders) up to pool_cut (fully paid), and
        // any share-rounding dust below pool_cut rolls into seed. The
        // remainder invariant must hold for EVERY pool_distributed in
        // that range, not just the endpoints.
        const poolCut = Math.floor((bal * POOL_FEE_BPS) / 10000);
        const candidates = [0, Math.floor(poolCut / 2), poolCut];
        for (const poolDistributed of candidates) {
          // Mirrors claim_pot: seed_cut = bal - winner - burn - pool.
          const seed = bal - winner - burn - poolDistributed;
          expect(winner).to.be.at.least(0);
          expect(burn).to.be.at.least(0);
          expect(poolDistributed).to.be.at.least(0);
          expect(poolDistributed).to.be.at.most(poolCut);
          expect(seed).to.be.at.least(0);
          expect(winner + poolDistributed + burn + seed).to.equal(bal);
        }
      }
    });
  });

  // ── Full-board pool payout + compute budget (F2) ───────────────────────
  // The suites above never pay more than 2-3 pool recipients because they
  // cycle at most 3 distinct players. The spec requires proving "a
  // full-board claim succeeds under a measured compute budget": a round
  // with 6 distinct funded players (5 eligible non-winner holders + 1
  // winner) so all 5 pool slots pay out in a single claim_pot, with the
  // settlement tx's consumed compute units measured against the 400_000
  // budget the cranker requests via preInstructions.
  describe("full-board pool payout (5 recipients) + compute budget", () => {
    it("pays all 5 eligible holders, winner 60%, vault drains, CU < 400_000", async () => {
      await settleActiveRound();
      await ensureSeedAndStart();

      const boardPlayers = [
        { kp: player1, ata: player1ATA },
        { kp: player2, ata: player2ATA },
        { kp: player3, ata: player3ATA },
        { kp: player5, ata: player5ATA },
        { kp: player6, ata: player6ATA },
      ];
      const winnerKp = player7;
      const winnerAtaAccount = player7ATA;

      // Space out 6 entries with real sleeps so each of the 5 board
      // players accrues genuine held>0 before being displaced. winnerKp
      // enters last (uncredited) so it never competes with the 5 eligible
      // holders for a board slot: 5 non-winner + 1 winner = 6 distinct
      // players total, fitting exactly within MAX_HELD_SLOTS (6).
      for (const p of boardPlayers) {
        await enterRound(p.kp, p.ata);
        await sleep(3000);
      }
      await enterRound(winnerKp, winnerAtaAccount); // credits boardPlayers[4] (~3s); winner takes throne

      // Decay the timer to the 5s floor with rapid re-entries cycling the
      // already-on-board players (accumulates onto their existing slots;
      // introduces no new distinct players, so none of the 5 is evicted),
      // then have the winner reclaim the throne last.
      let gs = await program.account.gameState.fetch(gameStatePDA);
      const ec = gs.entryCount.toNumber();
      const target = ec + 33;
      for (let i = ec; i < target; i++) {
        const p = boardPlayers[i % boardPlayers.length];
        await enterRound(p.kp, p.ata);
      }
      await enterRound(winnerKp, winnerAtaAccount); // winner = final buyer
      await waitForExpiry();

      const [roundStats] = findRoundStatsPDA(program.programId, gameStatePDA);
      const rs = await program.account.roundStats.fetch(roundStats);
      gs = await program.account.gameState.fetch(gameStatePDA);
      const winner = gs.lastBuyer;
      expect(winner.toBase58()).to.equal(winnerKp.publicKey.toBase58());

      const eligible = computeEligible(rs.top as any, winner);
      expect(eligible.length, "full board must pay all 5 eligible holders").to.equal(5);
      const eligibleAtas = eligible.map((e) => ata(e.player));

      const vaultBal = Number(
        (await getAccount(connection, vaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const supplyBefore = (
        await getMint(connection, tokenMint, undefined, TOKEN_2022_PROGRAM_ID)
      ).supply;
      const poolCut = (BigInt(vaultBal) * BigInt(POOL_FEE_BPS)) / 10000n;
      const denom = eligible.reduce(
        (acc, e) => acc + BigInt(e.heldSeconds.toString()),
        0n
      );

      const winnerAtaAddr = ata(winner);
      const winnerBefore = Number(
        (await getAccount(connection, winnerAtaAddr, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const seedBefore = Number(
        (await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const recipBefore: number[] = [];
      for (const a of eligibleAtas) {
        recipBefore.push(
          Number((await getAccount(connection, a, undefined, TOKEN_2022_PROGRAM_ID)).amount)
        );
      }

      const sig = await claimWithPool(gameStatePDA, winner, eligibleAtas);

      // All 5 eligible holders received floor(pool_cut * held_i / denom).
      let poolDistributed = 0n;
      for (let i = 0; i < eligibleAtas.length; i++) {
        const share = (poolCut * BigInt(eligible[i].heldSeconds.toString())) / denom;
        poolDistributed += share;
        const after = Number(
          (await getAccount(connection, eligibleAtas[i], undefined, TOKEN_2022_PROGRAM_ID)).amount
        );
        expect(after - recipBefore[i], `pool recipient ${i} (of 5)`).to.equal(Number(share));
      }
      expect(Number(poolDistributed), "pool must actually pay out").to.be.greaterThan(0);

      // Winner got exactly 60%.
      const expectedWinner = Math.floor((vaultBal * WINNER_FEE_BPS) / 10000);
      const winnerAfter = Number(
        (await getAccount(connection, winnerAtaAddr, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      expect(winnerAfter - winnerBefore).to.equal(expectedWinner);

      // Burn reduced supply by exactly 10%.
      const expectedBurn = Math.floor((vaultBal * BURN_FEE_BPS) / 10000);
      const supplyAfter = (
        await getMint(connection, tokenMint, undefined, TOKEN_2022_PROGRAM_ID)
      ).supply;
      expect(Number(supplyBefore - supplyAfter)).to.equal(expectedBurn);

      // Seed absorbed the remainder; vault fully drains to zero.
      const expectedSeed = vaultBal - expectedWinner - expectedBurn - Number(poolDistributed);
      const seedAfter = Number(
        (await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      expect(seedAfter - seedBefore).to.equal(expectedSeed);
      expect(
        Number((await getAccount(connection, vaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount)
      ).to.equal(0);

      // Everything accounted for.
      expect(
        expectedWinner + Number(poolDistributed) + expectedSeed + expectedBurn
      ).to.equal(vaultBal);

      // Measured compute budget: the settlement tx (winner + 5 pool
      // transfers + seed + burn) must fit under the 400_000 CU limit the
      // cranker requests via preInstructions.
      const tx = await fetchTxWithRetry(sig);
      const cu = tx.meta?.computeUnitsConsumed;
      expect(cu, "computeUnitsConsumed must be present in tx meta").to.exist;
      expect(cu!).to.be.lessThan(400_000);

      const finalGs = await program.account.gameState.fetch(gameStatePDA);
      expect(finalGs.isActive).to.equal(false);

      console.log(`    Full-board (5 recipients) claim CU consumed: ${cu}`);
      console.log(
        `    Winner ${expectedWinner}, pool ${poolDistributed} across 5, seed delta ${seedAfter - seedBefore}, burn ${expectedBurn}`
      );
    }).timeout(180000);
  });
});
