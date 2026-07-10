/**
 * Settlement cranker.
 *
 * Watches the game state on a short poll interval and runs the two
 * operator-gated instructions that move the game forward:
 *
 *   1. `claim_pot`. once a round's deadline has passed (plus a small
 *      grace window), split the pot 60/20/10/10 (winner/pool/seed/burn)
 *      and pay the winner.
 *   2. `start_round`. once the previous round has been claimed, bump
 *      to the next round so the game loop continues. Skipped with a
 *      warning if the seed vault is below `min_buy`.
 *
 * The cranker is intentionally a SINGLE background loop inside the
 * indexer process. Running it as its own service is possible but would
 * double the number of Solana connections, and the indexer is already
 * the natural owner of the operator hot key (it's the only service
 * that signs anything other than user-initiated traffic).
 *
 * Safety:
 *   - We cooldown for `MIN_ACTION_INTERVAL_MS` after any successful or
 *     failed action so a stale RPC read doesn't cause us to fire the
 *     same tx twice.
 *   - We never automatically top up the seed vault. If the seed vault
 *     ever drops below `min_buy` (in principle it shouldn't, now that
 *     `start_round` always retains a `min_buy` floor), the cranker logs
 *     and stops starting rounds until a human intervenes (deposit more
 *     seed manually).
 */

import * as fs from "fs";
import * as anchor from "@coral-xyz/anchor";
import {
  type AccountMeta,
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import bs58 from "bs58";
import type { Cluster } from "./config.js";
import type { PgClient } from "./db.js";

// Anchor's ESM build doesn't re-export BN at the root. access via
// the namespace. Typed loosely (`any` on the Anchor side) because the
// constructor signature we need is plain numeric.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const BN: new (n: number | string) => {
  toNumber(): number;
  toString(): string;
  add(other: unknown): unknown;
  eq(other: unknown): boolean;
  gtn(n: number): boolean;
  cmp(other: unknown): number;
} = (anchor as any).BN;
type BN = {
  toNumber(): number;
  toString(): string;
  add(other: unknown): unknown;
  eq(other: unknown): boolean;
  gtn(n: number): boolean;
  cmp(other: unknown): number;
};

/** One held-time board entry, matching the borsh-decoded `RoundStats.top` shape. */
export interface HeldEntryLike {
  player: PublicKey;
  heldSeconds: BN;
}

/**
 * Canonical eligible-pool ordering. MUST match the on-chain `eligible_top5`
 * sort (programs/last-cat-standing/src/lib.rs) byte-for-byte: held DESC,
 * then pubkey BYTES ascending. Comparing `toBase58()` strings instead
 * diverges from the contract on ties -- base58's variable-length encoding
 * does not preserve byte order -- and the settlement tx reverts with
 * PoolRecipientMismatch.
 */
export function compareHeldEntries(a: HeldEntryLike, b: HeldEntryLike): number {
  return (
    b.heldSeconds.cmp(a.heldSeconds) ||
    Buffer.compare(a.player.toBuffer(), b.player.toBuffer())
  );
}

// Associated token program is shared by classic SPL Token and
// Token-2022. ATA derivation on the other hand depends on which token
// program owns the mint, so we read the mint's owner at cranker
// startup (see startCranker below) and pass it into every ATA derive
// + instruction build.
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
);
const TOKEN_PROGRAM_ID_CLASSIC = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
);
const TOKEN_PROGRAM_ID_2022 = new PublicKey(
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
);

/**
 * Resolve the SPL token program that owns `mint`. The only two
 * acceptable owners on mainnet-beta are classic SPL Token
 * (TokenkegQ...) and Token-2022 (TokenzQd...); anything else means the
 * configured mint is not a real token and we refuse to start.
 */
async function resolveTokenProgram(
  conn: Connection,
  mint: PublicKey,
): Promise<PublicKey> {
  const info = await conn.getAccountInfo(mint, "confirmed");
  if (!info) {
    throw new Error(`Token mint ${mint.toBase58()} not found on chain`);
  }
  if (info.owner.equals(TOKEN_PROGRAM_ID_CLASSIC)) return TOKEN_PROGRAM_ID_CLASSIC;
  if (info.owner.equals(TOKEN_PROGRAM_ID_2022)) return TOKEN_PROGRAM_ID_2022;
  throw new Error(
    `Token mint ${mint.toBase58()} owned by unexpected program ${info.owner.toBase58()}`,
  );
}

/** Derive the associated token account address for (mint, owner, tokenProgram). */
function getAssociatedTokenAddress(
  mint: PublicKey,
  owner: PublicKey,
  tokenProgramId: PublicKey,
): PublicKey {
  const [ata] = PublicKey.findProgramAddressSync(
    [owner.toBuffer(), tokenProgramId.toBuffer(), mint.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  );
  return ata;
}

/**
 * Hand-built "CreateIdempotent" instruction for the associated-token-account
 * program (variant index 1 of `AssociatedTokenAccountInstruction`). No
 * `@solana/spl-token` dependency needed -- this mirrors the hand-derive
 * style `getAssociatedTokenAddress` above already uses. Safe to send even
 * when the ATA already exists; it's a no-op in that case.
 *
 * Accounts (per the SPL associated-token-account program):
 *   0. [writable, signer] payer
 *   1. [writable]         associated token account to create
 *   2. []                 wallet that owns the new ATA
 *   3. []                 token mint
 *   4. []                 system program
 *   5. []                 token program (classic or Token-2022)
 */
function createAssociatedTokenAccountIdempotentInstruction(
  payer: PublicKey,
  ata: PublicKey,
  owner: PublicKey,
  mint: PublicKey,
  tokenProgramId: PublicKey,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: anchor.web3.SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: tokenProgramId, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]), // AssociatedTokenAccountInstruction::CreateIdempotent
  });
}

export interface CrankerOptions {
  conn: Connection;
  db: PgClient;
  cluster: Cluster;
  programId: PublicKey;
  tokenMint: PublicKey;
  operatorHotKeyPath: string | null;
  operatorHotKeyB58: string | null;
  graceSec: number;
  pollMs: number;
  // When false, the cranker settles expired rounds but does NOT fire
  // start_round for the next one. A human has to kick the game back
  // off manually (tied to announcements on mainnet). When true, the
  // cranker rolls the game forward on its own once seed_vault has
  // enough for min_buy.
  autoStartRound: boolean;
  log: (msg: string) => void;
}

export interface CrankerHandle {
  stop: () => void;
}

/**
 * Load the operator hot key from whichever source the caller
 * configured. Path takes precedence if both are set. only devs should
 * be pointing at a path on disk, and a dev who set both almost
 * certainly wants the path variant.
 */
function loadOperatorKey(
  path: string | null,
  b58: string | null,
): Keypair {
  if (path) {
    const raw = fs.readFileSync(path, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.some((n) => typeof n !== "number")) {
      throw new Error(
        `Invalid operator keyfile at ${path}: expected a JSON array of bytes`,
      );
    }
    return Keypair.fromSecretKey(Uint8Array.from(parsed as number[]));
  }
  if (b58) {
    const decoded = bs58.decode(b58);
    return Keypair.fromSecretKey(decoded);
  }
  throw new Error("loadOperatorKey called with no source configured");
}

/** Minimum wait between any two actions, in milliseconds. */
const MIN_ACTION_INTERVAL_MS = 15_000;

/** Sleep helper that respects early exit via the shared `running` flag. */
function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export async function startCranker(
  opts: CrankerOptions,
): Promise<CrankerHandle> {
  const {
    conn,
    db,
    cluster,
    programId,
    tokenMint,
    operatorHotKeyPath,
    operatorHotKeyB58,
    graceSec,
    pollMs,
    autoStartRound,
    log,
  } = opts;

  const operator = loadOperatorKey(operatorHotKeyPath, operatorHotKeyB58);
  log(`cranker: operator ${operator.publicKey.toBase58()}`);

  // Resolve the token program once at startup. The contract accepts
  // either classic or 2022 via token_interface; whichever owns the
  // configured mint is the one every CPI has to route through.
  const tokenProgramId = await resolveTokenProgram(conn, tokenMint);
  log(`cranker: token_program ${tokenProgramId.toBase58()}`);

  // Anchor Program client. Re-uses the indexer's Connection so it
  // benefits from the same resilient-fetch wrapper.
  const wallet = new anchor.Wallet(operator);
  const provider = new anchor.AnchorProvider(conn, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });

  // The IDL is a frozen copy checked in under src/idl.json. see
  // package.json's sync-idl script. Anchor's generic types can't
  // follow a dynamically-loaded IDL, so we widen to `any` at the
  // single creation site rather than sprinkling casts through every
  // .methods / .account call below.
  const idl = JSON.parse(
    fs.readFileSync(new URL("./idl.json", import.meta.url), "utf8"),
  );
  // claimPot()'s builder needs remainingAccounts (pool recipient ATAs) and
  // preInstructions (the ComputeBudget bump) on top of the plain
  // accounts()/rpc() chain startRound() uses. Anchor's real MethodsBuilder
  // returns `this` from every setter, so these compose in any order.
  interface ClaimPotBuilder {
    accounts: (accounts: Record<string, PublicKey>) => ClaimPotBuilder;
    remainingAccounts: (accounts: AccountMeta[]) => ClaimPotBuilder;
    preInstructions: (ixs: TransactionInstruction[]) => ClaimPotBuilder;
    rpc: () => Promise<string>;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const program = new anchor.Program(idl, provider) as unknown as {
    coder: {
      accounts: {
        // Throws on a discriminator mismatch -- callers catch this and
        // treat a stale/foreign RoundStats layout as "no eligible pool"
        // rather than crashing (Codex-C1 tolerant read).
        decode: (accountName: string, data: Buffer) => unknown;
      };
    };
    methods: {
      claimPot: () => ClaimPotBuilder;
      startRound: () => {
        accounts: (accounts: Record<string, PublicKey>) => {
          rpc: () => Promise<string>;
        };
      };
    };
    account: {
      gameState: { fetch: (pda: PublicKey) => Promise<unknown> };
    };
  };

  // Derived PDAs. Computed once. the game state address never moves.
  const [gameStatePDA] = PublicKey.findProgramAddressSync(
    [Buffer.from("game"), tokenMint.toBuffer()],
    programId,
  );
  const [vaultPDA] = PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), gameStatePDA.toBuffer()],
    programId,
  );
  const [seedVaultPDA] = PublicKey.findProgramAddressSync(
    [Buffer.from("seed_vault"), gameStatePDA.toBuffer()],
    programId,
  );
  const [roundStatsPDA] = PublicKey.findProgramAddressSync(
    [Buffer.from("round_stats"), gameStatePDA.toBuffer()],
    programId,
  );

  // State for debouncing and to log state transitions only once.
  let running = true;
  let lastFiredAt = 0;
  let lastSeedTooLowFor: string | null = null; // "round:N" fingerprint
  let lastManualWaitFor: string | null = null; // "round:N" fingerprint for manual-start mode

  async function fetchSeedBalance(): Promise<bigint | null> {
    const info = await conn.getAccountInfo(seedVaultPDA, "confirmed");
    if (!info || info.data.length < 72) return null;
    return Buffer.from(info.data).readBigUInt64LE(64);
  }

  async function runClaimPot(game: {
    round: BN;
    lastBuyer: PublicKey;
  }): Promise<void> {
    const winner = game.lastBuyer;
    const winnerAta = getAssociatedTokenAddress(tokenMint, winner, tokenProgramId);
    const round = game.round.toString();

    log(
      `cranker: claim_pot round=${round} winner=${winner.toBase58()}`,
    );

    const reserved = await reserveSettlementAttempt(db, cluster, round);
    if (!reserved) {
      lastFiredAt = Date.now();
      log(
        `cranker: claim_pot skipped round=${round}; already confirmed or a recent attempt is still in flight`,
      );
      return;
    }

    try {
      // Tolerant RoundStats read (Codex-C1). `program.account.roundStats.fetch()`
      // THROWS on a missing/uninitialized PDA -- exactly the pre-upgrade
      // first-settlement case the on-chain degradation exists to handle.
      // Missing / wrong-owner / decode-failure / stale-round all collapse
      // to an empty eligible set, mirroring the contract's own fallback so
      // the cranker settles instead of crashing.
      let eligible: HeldEntryLike[] = [];
      const rsInfo = await conn.getAccountInfo(roundStatsPDA, "confirmed");
      if (rsInfo && rsInfo.owner.equals(programId)) {
        try {
          const rs = program.coder.accounts.decode("roundStats", rsInfo.data) as {
            round: BN;
            top: HeldEntryLike[];
          };
          if (rs.round.eq(game.round)) {
            eligible = rs.top.filter(
              (e) =>
                !e.player.equals(PublicKey.default) &&
                !e.player.equals(winner) &&
                e.heldSeconds.gtn(0),
            );
          }
        } catch {
          // Decode failure (stale layout / foreign data) -> no eligible pool.
        }
      }

      // Canonical order MUST match the contract's `to_bytes().cmp()` byte
      // order (Codex-C2), or settlement reverts with PoolRecipientMismatch.
      eligible.sort(compareHeldEntries);
      const top5 = eligible.slice(0, 5);
      const poolEntries = top5.map((e) => ({
        player: e.player,
        ata: getAssociatedTokenAddress(tokenMint, e.player, tokenProgramId),
      }));

      // Pre-create any missing pool-recipient ATAs in a SEPARATE tx before
      // the settlement tx (idempotent -- a no-op for ATAs that already
      // exist). A recipient closing their ATA between the two txs surfaces
      // as a settlement failure, which D4's retry loop covers.
      if (poolEntries.length > 0) {
        const ataInfos = await conn.getMultipleAccountsInfo(
          poolEntries.map((e) => e.ata),
          "confirmed",
        );
        const createIxs = poolEntries
          .filter((_, i) => !ataInfos[i])
          .map((e) =>
            createAssociatedTokenAccountIdempotentInstruction(
              operator.publicKey,
              e.ata,
              e.player,
              tokenMint,
              tokenProgramId,
            ),
          );
        if (createIxs.length > 0) {
          const createTx = new Transaction().add(...createIxs);
          await sendAndConfirmTransaction(conn, createTx, [operator], {
            commitment: "confirmed",
          });
        }
      }

      const poolAtaMetas: AccountMeta[] = poolEntries.map((e) => ({
        pubkey: e.ata,
        isWritable: true,
        isSigner: false,
      }));

      const tx = await program.methods
        .claimPot()
        .accounts({
          caller: operator.publicKey,
          gameState: gameStatePDA,
          tokenMint: tokenMint,
          winner,
          winnerTokenAccount: winnerAta,
          vault: vaultPDA,
          seedVault: seedVaultPDA,
          roundStats: roundStatsPDA,
          tokenProgram: tokenProgramId,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: anchor.web3.SystemProgram.programId,
        })
        .remainingAccounts(poolAtaMetas)
        .preInstructions([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 })])
        .rpc();
      lastFiredAt = Date.now();
      await updateSettlementAttempt(db, cluster, round, "confirmed", tx);
      log(`cranker: claim_pot ok ${tx} (pool_recipients=${poolAtaMetas.length})`);
    } catch (err) {
      lastFiredAt = Date.now();
      await updateSettlementAttempt(db, cluster, round, "failed", null).catch(() => {});
      log(
        `cranker: claim_pot FAILED round=${round}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  async function runStartRound(game: {
    round: BN;
    minBuy: BN;
  }): Promise<void> {
    const seed = await fetchSeedBalance();
    if (seed === null) {
      log(`cranker: seed_vault not found, skipping start_round`);
      return;
    }
    const minBuy = BigInt(game.minBuy.toString());
    if (seed < minBuy) {
      // Log once per (round) so we don't spam every poll tick while
      // the game waits for manual intervention.
      const prevRound = game.round.toString();
      const fp = `round:${prevRound}`;
      if (lastSeedTooLowFor !== fp) {
        const nextRound = BigInt(prevRound) + 1n;
        log(
          `cranker: seed ${seed} < min_buy ${minBuy}, cranker is NOT starting round ${nextRound}. top up the seed vault manually`,
        );
        lastSeedTooLowFor = fp;
      }
      return;
    }

    log(
      `cranker: start_round (previous=${game.round.toString()}, seed=${seed})`,
    );
    try {
      const tx = await program.methods
        .startRound()
        .accounts({
          caller: operator.publicKey,
          gameState: gameStatePDA,
          tokenMint: tokenMint,
          vault: vaultPDA,
          seedVault: seedVaultPDA,
          roundStats: roundStatsPDA,
          tokenProgram: tokenProgramId,
          systemProgram: anchor.web3.SystemProgram.programId,
        })
        .rpc();
      lastFiredAt = Date.now();
      lastSeedTooLowFor = null;
      log(`cranker: start_round ok ${tx}`);
    } catch (err) {
      lastFiredAt = Date.now();
      log(
        `cranker: start_round FAILED: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  async function tick(): Promise<void> {
    // Respect the cooldown no matter what. if we just fired, give the
    // chain a chance to reflect the new state before we read it again.
    if (Date.now() - lastFiredAt < MIN_ACTION_INTERVAL_MS) return;

    const gameRaw = await program.account.gameState.fetch(gameStatePDA);
    // Anchor returns a loosely-typed account struct; narrow the fields
    // we care about (BN for u64/i64, boolean for is_active, PublicKey).
    const game = gameRaw as unknown as {
      round: BN;
      deadline: BN;
      minBuy: BN;
      isActive: boolean;
      lastBuyer: PublicKey;
    };

    const now = Math.floor(Date.now() / 1000);
    const deadlineSec = game.deadline.toNumber();

    if (game.isActive) {
      // Round is running. Claim only once the deadline (+ grace) has
      // passed. `deadline === 0` means "waiting for first entry". not
      // our problem.
      if (deadlineSec > 0 && deadlineSec + graceSec <= now) {
        await runClaimPot(game);
      }
      return;
    }

    // Round not active. If autoStartRound is off, leave the next kick
    // off to a human and log once per round so we know the cranker saw
    // the transition without flooding the feed.
    if (!autoStartRound) {
      const fp = `round:${game.round.toString()}`;
      if (lastManualWaitFor !== fp) {
        log(
          `cranker: round ${game.round.toString()} settled, auto-start disabled. waiting for manual start_round`,
        );
        lastManualWaitFor = fp;
      }
      return;
    }

    // Auto mode: start the next round.
    await runStartRound(game);
  }

  const loop = async (): Promise<void> => {
    log(
      `cranker: online (poll=${pollMs}ms grace=${graceSec}s auto_start=${autoStartRound})`,
    );
    while (running) {
      try {
        await tick();
      } catch (err) {
        log(
          `cranker: tick error: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
      await sleep(pollMs);
    }
    log(`cranker: stopped`);
  };

  // Fire-and-forget the loop. We return immediately so the caller can
  // wire the stop handle into its shutdown path without blocking.
  loop();

  return {
    stop: () => {
      running = false;
    },
  };
}

/**
 * Reserve a settlement attempt for (cluster, round), claiming the right to
 * fire claim_pot for it this tick.
 *
 * At-most-once via `ON CONFLICT DO NOTHING` used to mean a single transient
 * failure (RPC hiccup, dropped tx, crashed process mid-flight) permanently
 * wedged the round: the first attempt's row would sit there forever and
 * every later tick would see "a row already exists" and skip (Task D4).
 *
 * Now the upsert's DO UPDATE only fires -- and only then counts as
 * "reserved" -- when the existing row is `failed`, or `sent` but stale
 * (no `updateSettlementAttempt` landed within the retry window, i.e. the
 * previous attempt likely crashed/hung before confirming or failing). A
 * `confirmed` row, or a `sent` row still inside the window, matches
 * neither WHERE arm, so Postgres performs no update and `rowCount` comes
 * back 0 -- `confirmed` is therefore permanently terminal, exactly like a
 * fresh INSERT conflict used to be for every status.
 */
export async function reserveSettlementAttempt(
  db: PgClient,
  cluster: Cluster,
  round: string,
): Promise<boolean> {
  const res = await db.query(
    `INSERT INTO settlement_attempts (cluster, round, status, updated_at)
       VALUES ($1, $2, 'sent', now())
       ON CONFLICT (cluster, round) DO UPDATE
         SET status = 'sent', updated_at = now()
         WHERE settlement_attempts.status = 'failed'
            OR (settlement_attempts.status = 'sent' AND settlement_attempts.updated_at < now() - interval '2 minutes')`,
    [cluster, round],
  );
  return (res.rowCount ?? 0) > 0;
}

async function updateSettlementAttempt(
  db: PgClient,
  cluster: Cluster,
  round: string,
  status: "confirmed" | "failed",
  txSignature: string | null,
): Promise<void> {
  await db.query(
    `UPDATE settlement_attempts
        SET status = $3,
            tx_signature = COALESCE($4, tx_signature),
            updated_at = now()
      WHERE cluster = $1 AND round = $2`,
    [cluster, round, status, txSignature],
  );
}
