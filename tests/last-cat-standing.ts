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
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createMint,
  createAccount,
  createAssociatedTokenAccount,
  mintTo,
  getAccount,
  getMint,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { expect } from "chai";

// ── Test keypairs (must match pubkeys compiled with `testing` feature) ───────

const TEST_MINT_SECRET = Uint8Array.from([
  119, 38, 144, 117, 36, 21, 151, 219, 156, 76, 32, 129, 186, 16, 61, 68, 138,
  160, 8, 57, 233, 116, 61, 159, 77, 121, 232, 108, 165, 174, 248, 199, 168,
  148, 41, 174, 2, 239, 53, 99, 66, 100, 154, 26, 211, 109, 69, 28, 76, 225,
  132, 212, 137, 200, 66, 59, 129, 152, 125, 180, 74, 243, 235, 242,
]);
const TEST_AUTHORITY_SECRET = Uint8Array.from([
  7, 240, 200, 170, 234, 223, 203, 241, 15, 186, 23, 186, 159, 85, 125, 212, 75,
  193, 227, 62, 123, 74, 215, 47, 15, 32, 187, 207, 140, 130, 201, 71, 178, 197,
  133, 138, 132, 152, 26, 221, 234, 185, 107, 173, 140, 77, 117, 138, 224, 19,
  106, 69, 83, 155, 246, 88, 233, 249, 204, 190, 29, 188, 201, 247,
]);

const mintKeypair = Keypair.fromSecretKey(TEST_MINT_SECRET);
const authorityKeypair = Keypair.fromSecretKey(TEST_AUTHORITY_SECRET);

const EXPECTED_MINT = "CM4Xh7XWb1dQY2BRYpb8qiiR4UsH6wVrsPJfnJNWTWr5";
const EXPECTED_AUTHORITY = "D2rG3SRhWjYRebELGqe5qYSqREGQi5T9qG2s5u4yX6KY";

// ── Constants (mirror the contract — 90/5/5 burn model) ─────────────────────

const DECIMALS = 6;
const MIN_BUY = 1000 * 10 ** DECIMALS;
const BASE_TIME_EXTENSION = 300;
const MIN_TIME_EXTENSION = 30;
const DECAY_RATE_BPS = 500;
const WINNER_FEE_BPS = 9000; // 90%
const SEED_FEE_BPS = 500; // 5%
const BURN_FEE_BPS = 500; // 5% burned permanently

// ── Helpers ─────────────────────────────────────────────────────────────────

function calcTimeExtension(entries: number): number {
  if (entries >= 150) return MIN_TIME_EXTENSION;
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
function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("last-cat-standing (90/5/5 burn model)", () => {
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

  let player1ATA: PublicKey;
  let player2ATA: PublicKey;
  let player3ATA: PublicKey;
  let player4TokenAccount: PublicKey;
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
    ]);

    tokenMint = await createMint(
      connection,
      authorityKeypair,
      authorityKeypair.publicKey,
      null,
      DECIMALS,
      mintKeypair
    );
    expect(tokenMint.toBase58()).to.equal(EXPECTED_MINT);
    altMint = await createMint(
      connection,
      authorityKeypair,
      authorityKeypair.publicKey,
      null,
      DECIMALS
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
      player1.publicKey
    );
    player2ATA = await createAssociatedTokenAccount(
      connection,
      player2,
      tokenMint,
      player2.publicKey
    );
    player3ATA = await createAssociatedTokenAccount(
      connection,
      player3,
      tokenMint,
      player3.publicKey
    );
    player4TokenAccount = await createAccount(
      connection,
      player4,
      tokenMint,
      player4.publicKey
    );
    authorityATA = await createAssociatedTokenAccount(
      connection,
      authorityKeypair,
      tokenMint,
      authorityKeypair.publicKey
    );

    await Promise.all([
      mintTo(
        connection,
        authorityKeypair,
        tokenMint,
        player1ATA,
        authorityKeypair,
        amt
      ),
      mintTo(
        connection,
        authorityKeypair,
        tokenMint,
        player2ATA,
        authorityKeypair,
        amt
      ),
      mintTo(
        connection,
        authorityKeypair,
        tokenMint,
        player3ATA,
        authorityKeypair,
        amt
      ),
      mintTo(
        connection,
        authorityKeypair,
        tokenMint,
        player4TokenAccount,
        authorityKeypair,
        amt
      ),
      mintTo(
        connection,
        authorityKeypair,
        tokenMint,
        authorityATA,
        authorityKeypair,
        amt
      ),
    ]);

    initialMintSupply = (await getMint(connection, tokenMint)).supply;
  });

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
          tokenProgram: TOKEN_PROGRAM_ID,
          rent: SYSVAR_RENT_PUBKEY,
        })
        .signers([authorityKeypair])
        .rpc();

      const gs = await program.account.gameState.fetch(gameStatePDA);
      expect(gs.authority.toBase58()).to.equal(
        authorityKeypair.publicKey.toBase58()
      );
      expect(gs.tokenMint.toBase58()).to.equal(tokenMint.toBase58());
      expect(gs.tokenDecimals).to.equal(DECIMALS);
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
            tokenProgram: TOKEN_PROGRAM_ID,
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
            tokenProgram: TOKEN_PROGRAM_ID,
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
          tokenProgram: TOKEN_PROGRAM_ID,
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
            tokenProgram: TOKEN_PROGRAM_ID,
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
          tokenProgram: TOKEN_PROGRAM_ID,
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
            tokenProgram: TOKEN_PROGRAM_ID,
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
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([player1])
          .rpc();
        expect.fail("Should fail");
      } catch (err: any) {
        expect(err.toString()).to.include("InvalidSeedVault");
      }
    });
  });

  // ── start_round ───────────────────────────────────────────────────────

  describe("start_round", () => {
    it("starts round 1", async () => {
      const preSeed = (
        await program.account.gameState.fetch(gameStatePDA)
      ).seedAmount.toNumber();
      await program.methods
        .startRound()
        .accountsStrict({
          caller: authorityKeypair.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          vault: vaultPDA,
          seedVault: seedVaultPDA,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([authorityKeypair])
        .rpc();

      const gs = await program.account.gameState.fetch(gameStatePDA);
      expect(gs.isActive).to.equal(true);
      expect(gs.potAmount.toNumber()).to.equal(preSeed);
      expect(gs.seedAmount.toNumber()).to.equal(0);
    });

    it("fails if already active", async () => {
      try {
        await program.methods
          .startRound()
          .accountsStrict({
            caller: authorityKeypair.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([authorityKeypair])
          .rpc();
        expect.fail("Should fail");
      } catch (err: any) {
        expect(err.toString()).to.include("RoundAlreadyActive");
      }
    });

    it("rejects unauthorized callers", async () => {
      try {
        await program.methods
          .startRound()
          .accountsStrict({
            caller: player1.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([player1])
          .rpc();
        expect.fail("Should fail");
      } catch (err: any) {
        expect(err.toString()).to.include("UnauthorizedRoundStarter");
      }
    });

    it("rejects a non-canonical vault account", async () => {
      try {
        await program.methods
          .startRound()
          .accountsStrict({
            caller: authorityKeypair.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            vault: authorityATA,
            seedVault: seedVaultPDA,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([authorityKeypair])
          .rpc();
        expect.fail("Should fail");
      } catch (err: any) {
        expect(err.toString()).to.include("InvalidVault");
      }
    });
  });

  // ── enter_round ───────────────────────────────────────────────────────

  describe("enter_round", () => {
    it("first entry sets deadline to now + 300", async () => {
      await program.methods
        .enterRound()
        .accountsStrict({
          player: player1.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player1ATA,
          vault: vaultPDA,
          tokenProgram: TOKEN_PROGRAM_ID,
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
      await program.methods
        .enterRound()
        .accountsStrict({
          player: player2.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player2ATA,
          vault: vaultPDA,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([player2])
        .rpc();
      const gs = await program.account.gameState.fetch(gameStatePDA);
      expect(gs.lastBuyer.toBase58()).to.equal(player2.publicKey.toBase58());
      expect(gs.entryCount.toNumber()).to.equal(2);
    });

    it("third entry works", async () => {
      await program.methods
        .enterRound()
        .accountsStrict({
          player: player3.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player3ATA,
          vault: vaultPDA,
          tokenProgram: TOKEN_PROGRAM_ID,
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
      const vault = await getAccount(connection, vaultPDA);
      expect(Number(vault.amount)).to.equal(MIN_BUY * 9); // 6 seed + 3 entries
      expect(gs.potAmount.toNumber()).to.equal(Number(vault.amount));
    });

    it("same player can re-enter", async () => {
      await program.methods
        .enterRound()
        .accountsStrict({
          player: player1.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player1ATA,
          vault: vaultPDA,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([player1])
        .rpc();
      expect(
        (
          await program.account.gameState.fetch(gameStatePDA)
        ).entryCount.toNumber()
      ).to.equal(4);
    });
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
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([player1])
        .rpc();
      const gs = await program.account.gameState.fetch(gameStatePDA);
      expect(gs.potAmount.toNumber()).to.equal(potBefore + MIN_BUY * 2);
      expect(gs.seedAmount.toNumber()).to.equal(0);
    });
  });

  // ── claim_pot error cases ─────────────────────────────────────────────

  describe("claim_pot (error cases)", () => {
    it("fails if not expired", async () => {
      const gs = await program.account.gameState.fetch(gameStatePDA);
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
              gs.lastBuyer
            ),
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            tokenProgram: TOKEN_PROGRAM_ID,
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
            winnerTokenAccount: getAssociatedTokenAddressSync(tokenMint, fake),
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            tokenProgram: TOKEN_PROGRAM_ID,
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

  // ── Full round 1 claim with burn verification ─────────────────────────

  describe("full round 1 claim (burn verification)", () => {
    let winnerBalanceBefore: bigint;
    let supplyBeforeClaim: bigint;
    let seedBeforeClaim = 0;

    it("add entries to reach 30s timer", async () => {
      const current = (
        await program.account.gameState.fetch(gameStatePDA)
      ).entryCount.toNumber();
      const players = [
        { kp: player1, ata: player1ATA },
        { kp: player2, ata: player2ATA },
        { kp: player3, ata: player3ATA },
      ];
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
            tokenProgram: TOKEN_PROGRAM_ID,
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

    it("one more entry → 30s timer, record state", async () => {
      await program.methods
        .enterRound()
        .accountsStrict({
          player: player1.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player1ATA,
          vault: vaultPDA,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([player1])
        .rpc();
      expect(
        (
          await program.account.gameState.fetch(gameStatePDA)
        ).entryCount.toNumber()
      ).to.equal(151);

      winnerBalanceBefore = (await getAccount(connection, player1ATA)).amount;
      supplyBeforeClaim = (await getMint(connection, tokenMint)).supply;
      seedBeforeClaim = Number(
        (await getAccount(connection, seedVaultPDA)).amount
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

    it("claim_pot: 90% winner, 5% burned, 5% seed", async () => {
      const gs = await program.account.gameState.fetch(gameStatePDA);
      const winner = gs.lastBuyer;
      const vaultBal = Number((await getAccount(connection, vaultPDA)).amount);

      const expectedWinner = Math.floor((vaultBal * WINNER_FEE_BPS) / 10000);
      const expectedBurn = Math.floor((vaultBal * BURN_FEE_BPS) / 10000);
      const expectedSeed = vaultBal - expectedWinner - expectedBurn;

      const winnerATA = getAssociatedTokenAddressSync(tokenMint, winner);

      // Cranker (not winner) claims — permissionless
      await program.methods
        .claimPot()
        .accountsStrict({
          caller: cranker.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          winner,
          winnerTokenAccount: winnerATA,
          vault: vaultPDA,
          seedVault: seedVaultPDA,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([cranker])
        .rpc();

      // Verify state reset
      const newGs = await program.account.gameState.fetch(gameStatePDA);
      expect(newGs.isActive).to.equal(false);
      expect(newGs.round.toNumber()).to.equal(2);
      expect(newGs.potAmount.toNumber()).to.equal(0);
      expect(newGs.entryCount.toNumber()).to.equal(0);

      // Verify winner payout (90%)
      const winnerAfter = Number(
        (await getAccount(connection, winnerATA)).amount
      );
      const winnerReceived = winnerAfter - Number(winnerBalanceBefore);
      expect(winnerReceived).to.equal(expectedWinner);

      // Verify seed (5% + rounding dust)
      const seedVaultBal = Number(
        (await getAccount(connection, seedVaultPDA)).amount
      );
      expect(seedVaultBal).to.equal(seedBeforeClaim + expectedSeed);
      expect(newGs.seedAmount.toNumber()).to.equal(expectedSeed);

      // *** CRITICAL: Verify burn reduced total supply ***
      const supplyAfter = (await getMint(connection, tokenMint)).supply;
      const actualBurned = Number(supplyBeforeClaim - supplyAfter);
      expect(actualBurned).to.equal(expectedBurn);

      // Verify vault is empty
      expect(Number((await getAccount(connection, vaultPDA)).amount)).to.equal(
        0
      );

      // Verify everything adds up (winner + seed + burned = vault)
      expect(
        winnerReceived + (seedVaultBal - seedBeforeClaim) + actualBurned
      ).to.equal(vaultBal);

      console.log(`    Vault: ${vaultBal}`);
      console.log(`    Winner (90%): ${winnerReceived}`);
      console.log(`    Burned (5%):  ${actualBurned} 🔥`);
      console.log(`    Seed   (5%):  ${seedVaultBal - seedBeforeClaim}`);
      console.log(
        `    Supply before: ${supplyBeforeClaim}, after: ${supplyAfter}`
      );
    });
  });

  // ── Round 2 from seed ─────────────────────────────────────────────────

  describe("round 2 from seed", () => {
    it("starts round 2 with seed from round 1", async () => {
      const gs = await program.account.gameState.fetch(gameStatePDA);
      expect(gs.isActive).to.equal(false);
      const seedBefore = gs.seedAmount.toNumber();
      expect(seedBefore).to.be.greaterThan(0);

      await program.methods
        .startRound()
        .accountsStrict({
          caller: authorityKeypair.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          vault: vaultPDA,
          seedVault: seedVaultPDA,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([authorityKeypair])
        .rpc();

      const newGs = await program.account.gameState.fetch(gameStatePDA);
      expect(newGs.isActive).to.equal(true);
      expect(newGs.round.toNumber()).to.equal(2);
      expect(newGs.potAmount.toNumber()).to.equal(seedBefore);
    });

    it("play round 2, claim, verify burn again", async () => {
      const players = [
        { kp: player1, ata: player1ATA },
        { kp: player2, ata: player2ATA },
        { kp: player3, ata: player3ATA },
      ];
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
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([p.kp])
          .rpc();
      }

      const gs = await program.account.gameState.fetch(gameStatePDA);
      const lastBuyer = gs.lastBuyer;
      const supplyBefore = (await getMint(connection, tokenMint)).supply;
      const vaultBal = Number((await getAccount(connection, vaultPDA)).amount);

      console.log("    Waiting 35s for round 2 expiry...");
      await sleep(35000);

      const winnerATA = getAssociatedTokenAddressSync(tokenMint, lastBuyer);
      const winnerBefore = Number(
        (await getAccount(connection, winnerATA)).amount
      );

      await program.methods
        .claimPot()
        .accountsStrict({
          caller: cranker.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          winner: lastBuyer,
          winnerTokenAccount: winnerATA,
          vault: vaultPDA,
          seedVault: seedVaultPDA,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([cranker])
        .rpc();

      const finalGs = await program.account.gameState.fetch(gameStatePDA);
      expect(finalGs.round.toNumber()).to.equal(3);
      expect(finalGs.isActive).to.equal(false);

      // Verify burn
      const supplyAfter = (await getMint(connection, tokenMint)).supply;
      const burned = Number(supplyBefore - supplyAfter);
      const expectedBurn = Math.floor((vaultBal * BURN_FEE_BPS) / 10000);
      expect(burned).to.equal(expectedBurn);

      console.log(
        `    Round 2 burned: ${burned} 🔥 (supply: ${supplyBefore} → ${supplyAfter})`
      );
    }).timeout(180000);
  });

  // ── Security: wrong token account owner ───────────────────────────────

  describe("security: wrong token account owner", () => {
    it("enter_round rejects mismatched player/token account", async () => {
      const gs = await program.account.gameState.fetch(gameStatePDA);
      if (!gs.isActive) {
        const seedBal = Number(
          (await getAccount(connection, seedVaultPDA)).amount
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
              tokenProgram: TOKEN_PROGRAM_ID,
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
            tokenProgram: TOKEN_PROGRAM_ID,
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
            tokenProgram: TOKEN_PROGRAM_ID,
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
    it("requires the winner ATA to exist before claim_pot", async () => {
      const gs = await program.account.gameState.fetch(gameStatePDA);
      if (!gs.isActive) {
        const seedBal = Number(
          (await getAccount(connection, seedVaultPDA)).amount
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
              tokenProgram: TOKEN_PROGRAM_ID,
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
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([authorityKeypair])
          .rpc();
      }

      await program.methods
        .enterRound()
        .accountsStrict({
          player: player4.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player4TokenAccount,
          vault: vaultPDA,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([player4])
        .rpc();

      const freshWinnerAta = getAssociatedTokenAddressSync(
        tokenMint,
        player4.publicKey
      );
      const preClaimAtaInfo = await connection.getAccountInfo(freshWinnerAta);
      expect(preClaimAtaInfo).to.equal(null);

      await sleep(35000);

      try {
        await program.methods
          .claimPot()
          .accountsStrict({
            caller: cranker.publicKey,
            gameState: gameStatePDA,
            tokenMint,
            winner: player4.publicKey,
            winnerTokenAccount: freshWinnerAta,
            vault: vaultPDA,
            seedVault: seedVaultPDA,
            tokenProgram: TOKEN_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([cranker])
          .rpc();
        expect.fail("Should fail");
      } catch (err) {
        expect(err).to.exist;
      }

      await createAssociatedTokenAccount(
        connection,
        cranker,
        tokenMint,
        player4.publicKey
      );

      await program.methods
        .claimPot()
        .accountsStrict({
          caller: cranker.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          winner: player4.publicKey,
          winnerTokenAccount: freshWinnerAta,
          vault: vaultPDA,
          seedVault: seedVaultPDA,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([cranker])
        .rpc();

      const postClaimWinnerAta = await getAccount(connection, freshWinnerAta);
      expect(Number(postClaimWinnerAta.amount)).to.be.greaterThan(0);
    }).timeout(60000);

    it("rejects claim_pot with a mismatched mint account", async () => {
      const seedBal = Number(
        (await getAccount(connection, seedVaultPDA)).amount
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
            tokenProgram: TOKEN_PROGRAM_ID,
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
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([authorityKeypair])
        .rpc();

      await program.methods
        .enterRound()
        .accountsStrict({
          player: player1.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player1ATA,
          vault: vaultPDA,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([player1])
        .rpc();

      await sleep(35000);

      const winnerAta = getAssociatedTokenAddressSync(
        tokenMint,
        player1.publicKey
      );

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
            tokenProgram: TOKEN_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([cranker])
          .rpc();
        expect.fail("Should fail");
      } catch (err: any) {
        expect(err.toString()).to.include("InvalidMint");
      }
    }).timeout(60000);
  });

  // ── Timer decay (pure math) ───────────────────────────────────────────

  describe("timer decay formula", () => {
    it("0 entries → 300s", () => {
      expect(calcTimeExtension(0)).to.equal(300);
    });
    it("1 entry → 285s", () => {
      expect(calcTimeExtension(1)).to.equal(285);
    });
    it("20 entries → 102s", () => {
      expect(calcTimeExtension(20)).to.equal(102);
    });
    it("50 entries → 30s (floor)", () => {
      expect(calcTimeExtension(50)).to.equal(30);
    });
    it("100 entries → 30s (floor)", () => {
      expect(calcTimeExtension(100)).to.equal(30);
    });
    it("150 entries → 30s (floor)", () => {
      expect(calcTimeExtension(150)).to.equal(30);
    });
    it("200+ → still 30s", () => {
      expect(calcTimeExtension(200)).to.equal(30);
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

  // ── Fee split math (pure, deflationary model) ─────────────────────────

  describe("fee split math (90/5/5 burn)", () => {
    it("BPS sum to 10000", () => {
      expect(WINNER_FEE_BPS + SEED_FEE_BPS + BURN_FEE_BPS).to.equal(10000);
    });

    it("remainder pattern: total always matches, dust → seed", () => {
      for (const bal of [
        1, 3, 7, 11, 100, 999, 10001, 1_000_000_000, 999_999_999_999,
      ]) {
        const winner = Math.floor((bal * WINNER_FEE_BPS) / 10000);
        const burn = Math.floor((bal * BURN_FEE_BPS) / 10000);
        const seed = bal - winner - burn;
        expect(winner).to.be.at.least(0);
        expect(burn).to.be.at.least(0);
        expect(seed).to.be.at.least(0);
        expect(winner + burn + seed).to.equal(bal);
      }
    });
  });
});
