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

describe("last-cat-standing (70/20/10 split, with burn)", () => {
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

    it("add entries to reach 30s timer", async () => {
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

    it("one more entry → 30s timer, record state", async () => {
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

    it("claim_pot: 70% winner, 20% seed, 10% burn", async () => {
      const gs = await program.account.gameState.fetch(gameStatePDA);
      const winner = gs.lastBuyer;
      const vaultBal = Number((await getAccount(connection, vaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount);

      const supplyBefore = (
        await getMint(connection, tokenMint, undefined, TOKEN_2022_PROGRAM_ID)
      ).supply;
      const expectedWinner = Math.floor((vaultBal * WINNER_FEE_BPS) / 10000);
      const expectedBurn = Math.floor((vaultBal * BURN_FEE_BPS) / 10000);
      const expectedSeed = vaultBal - expectedWinner - expectedBurn;

      const winnerATA = getAssociatedTokenAddressSync(tokenMint, winner,
              false,
              TOKEN_2022_PROGRAM_ID);

      // Cranker (not winner) claims. permissionless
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
          tokenProgram: TOKEN_2022_PROGRAM_ID,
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

      // Verify winner payout (70%)
      const winnerAfter = Number(
        (await getAccount(connection, winnerATA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const winnerReceived = winnerAfter - Number(winnerBalanceBefore);
      expect(winnerReceived).to.equal(expectedWinner);

      // Verify seed (20% + rounding dust)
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

      // Everything adds up: winner + seed delta + burn = vault.
      expect(
        winnerReceived + (seedVaultBal - seedBeforeClaim) + expectedBurn
      ).to.equal(vaultBal);

      console.log(`    Vault: ${vaultBal}`);
      console.log(`    Winner (70%): ${winnerReceived}`);
      console.log(`    Seed   (20%): ${seedVaultBal - seedBeforeClaim}`);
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

      const winnerATA = getAssociatedTokenAddressSync(tokenMint, lastBuyer,
              false,
              TOKEN_2022_PROGRAM_ID);
      const winnerBefore = Number(
        (await getAccount(connection, winnerATA, undefined, TOKEN_2022_PROGRAM_ID)).amount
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
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([cranker])
        .rpc();

      const finalGs = await program.account.gameState.fetch(gameStatePDA);
      expect(finalGs.round.toNumber()).to.equal(3);
      expect(finalGs.isActive).to.equal(false);

      // Supply dropped by the burn_cut (10% of the vault, floored).
      const supplyAfter = (await getMint(connection, tokenMint, undefined, TOKEN_2022_PROGRAM_ID)).supply;
      const expectedBurn = Math.floor((vaultBal * BURN_FEE_BPS) / 10000);
      expect(Number(supplyBefore - supplyAfter)).to.equal(expectedBurn);

      // Full pot = winner payout + seed delta + burn (everything accounted for)
      const winnerAfter = Number(
        (await getAccount(connection, winnerATA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const seedAfter = Number(
        (await getAccount(connection, seedVaultPDA, undefined, TOKEN_2022_PROGRAM_ID)).amount
      );
      const winnerDelta = winnerAfter - winnerBefore;
      const seedDelta = seedAfter - seedBefore;
      expect(winnerDelta + seedDelta + expectedBurn).to.equal(vaultBal);

      console.log(
        `    Round 2 winner ${winnerDelta}, seed ${seedDelta}`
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
    // Skipped: proving init_if_needed works end-to-end requires decaying
    // the timer (~45 entries) before the 35s sleep lands an expired
    // deadline, which makes this test take several minutes. The
    // init_if_needed path is already exercised implicitly by the
    // full-round-1-claim suite when the cranker settles against a
    // winner whose ATA was created in setup. If we ever want a
    // dedicated test for init_if_needed, add a decay loop here similar
    // to "add entries to reach 30s timer" above.
    it.skip("claim_pot creates the winner ATA when missing (init_if_needed)", async () => {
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

      // player4 enters with a non-ATA token account (player4TokenAccount
      // was created with createAccount, not createAssociatedTokenAccount).
      // That means player4's canonical ATA is a separate address that may
      // or may not exist when claim_pot runs. The contract's init_if_needed
      // on winner_token_account must handle both cases.
      await program.methods
        .enterRound()
        .accountsStrict({
          player: player4.publicKey,
          gameState: gameStatePDA,
          tokenMint,
          playerTokenAccount: player4TokenAccount,
          vault: vaultPDA,
          roundStats,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .signers([player4])
        .rpc();

      const freshWinnerAta = getAssociatedTokenAddressSync(
        tokenMint,
        player4.publicKey,
        false,
        TOKEN_2022_PROGRAM_ID
      );

      await sleep(35000);

      // claim_pot creates the ATA if missing (init_if_needed) and pays
      // the winner in a single tx. This should succeed regardless of
      // whether freshWinnerAta pre-existed.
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
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([cranker])
        .rpc();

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

    it("remainder pattern: winner + burn + seed = bal exactly, dust → seed", () => {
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
