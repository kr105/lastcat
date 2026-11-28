/**
 * Round scheduler.
 *
 * Fires start_round on a fixed daily UTC schedule so rounds happen at
 * predictable times the community can plan around (not knowing when the
 * next round starts kills momentum).
 *
 * Config model:
 *   - `slots`: list of "HH:MM" UTC times. Each repeats daily.
 *   - At (slot - 30 min): if no round is active, post a Telegram
 *     pre-announcement. If a round is still running we skip it (logged,
 *     not posted) so the feed doesn't tease a round that can't start yet.
 *   - At (slot - 5 min): same guard as T-30.
 *   - At (slot): read game state. If inactive AND seed_vault >= min_buy,
 *     fire start_round signed by the same operator hot key the cranker
 *     uses. Otherwise post a skipped-notification to Telegram so the
 *     operator sees the miss and can intervene.
 *
 * Timing:
 *   - The loop wakes at every UTC minute boundary. A phase runs on the
 *     first tick at or after its target time, as long as that tick is
 *     within CATCH_UP_MS of the target, so a late or skipped tick (slow
 *     RPC, GC pause, restart) still runs it.
 *   - Each phase runs once per slot occurrence, tracked in memory under
 *     "<phase>@YYYY-MM-DD-HH:MM". A phase whose work throws is retried on
 *     the next tick inside the window.
 *   - The tracking does not survive a restart, so restarting inside a
 *     window can repeat that phase's Telegram post. start_round cannot
 *     double-fire: fireStart reads is_active first, and the program
 *     rejects start_round while a round is active.
 *
 * Coexistence with the cranker:
 *   - The cranker may be configured with autoStartRound=true for
 *     devnet or quick-loop testing. On mainnet we expect
 *     autoStartRound=false and the scheduler to drive start_round.
 *     This scheduler does NOT settle rounds; that's the cranker's
 *     job.
 */

import * as anchor from "@coral-xyz/anchor";
import * as fs from "fs";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
} from "@solana/web3.js";
import bs58 from "bs58";
import { formatCat, type TelegramNotifier } from "./telegram.js";

/** The bn.js methods this file calls on Anchor-decoded u64 fields. */
type BN = { toString(): string };

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** How late a tick may be and still run a phase it would otherwise miss. */
const CATCH_UP_MS = 3 * MINUTE_MS;

type Phase = "pre30" | "pre5" | "start";
const PHASES: ReadonlyArray<{ phase: Phase; leadMs: number }> = [
  { phase: "pre30", leadMs: 30 * MINUTE_MS },
  { phase: "pre5", leadMs: 5 * MINUTE_MS },
  { phase: "start", leadMs: 0 },
];

// The contract uses anchor_spl::token_interface which accepts both
// classic and Token-2022 mints, but the tokenProgram account passed
// on the wire must match the mint the contract is being invoked on.
// We resolve it once at startup from the configured mint's owner
// (see startScheduler below).
const TOKEN_PROGRAM_ID_CLASSIC = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
);
const TOKEN_PROGRAM_ID_2022 = new PublicKey(
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
);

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

export interface SchedulerOptions {
  conn: Connection;
  programId: PublicKey;
  tokenMint: PublicKey;
  operatorHotKeyPath: string | null;
  operatorHotKeyB58: string | null;
  slotsUtc: string[]; // ["13:00", "21:00"]
  telegram: TelegramNotifier;
  log: (msg: string) => void;
}

export interface SchedulerHandle {
  stop: () => void;
}

/** Parses "HH:MM" into {h, m} or throws. */
function parseSlot(s: string): { h: number; m: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!match || match[1] === undefined || match[2] === undefined) {
    throw new Error(`invalid slot "${s}": expected HH:MM`);
  }
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  if (h < 0 || h > 23 || m < 0 || m > 59) {
    throw new Error(`invalid slot "${s}": out of range`);
  }
  return { h, m };
}

function fmtSlot(h: number, m: number): string {
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function loadOperatorKey(
  path: string | null,
  b58: string | null,
): Keypair {
  if (path) {
    const raw = fs.readFileSync(path, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.some((n) => typeof n !== "number")) {
      throw new Error(`Invalid operator keyfile at ${path}`);
    }
    return Keypair.fromSecretKey(Uint8Array.from(parsed as number[]));
  }
  if (b58) {
    return Keypair.fromSecretKey(bs58.decode(b58));
  }
  throw new Error("scheduler: no operator key source configured");
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** A timestamp's UTC date as "YYYY-MM-DD". */
function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Milliseconds until the next UTC minute boundary. */
function msUntilNextMinute(): number {
  return MINUTE_MS - (Date.now() % MINUTE_MS);
}

export async function startScheduler(
  opts: SchedulerOptions,
): Promise<SchedulerHandle> {
  const {
    conn,
    programId,
    tokenMint,
    operatorHotKeyPath,
    operatorHotKeyB58,
    slotsUtc,
    telegram,
    log,
  } = opts;

  if (slotsUtc.length === 0) {
    log("scheduler: no slots configured, not starting");
    return { stop: () => {} };
  }

  const slots = slotsUtc.map(parseSlot);
  log(
    `scheduler: online · slots(UTC)=${slots.map((s) => fmtSlot(s.h, s.m)).join(", ")}`,
  );

  const operator = loadOperatorKey(operatorHotKeyPath, operatorHotKeyB58);
  log(`scheduler: operator ${operator.publicKey.toBase58()}`);

  // Resolve the token program from the configured mint. Same as the
  // cranker: whichever program owns the mint is the one start_round
  // has to dispatch through.
  const tokenProgramId = await resolveTokenProgram(conn, tokenMint);
  log(`scheduler: token_program ${tokenProgramId.toBase58()}`);

  const wallet = new anchor.Wallet(operator);
  const provider = new anchor.AnchorProvider(conn, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });

  const idl = JSON.parse(
    fs.readFileSync(new URL("./idl.json", import.meta.url), "utf8"),
  );
  const program = new anchor.Program(idl, provider) as unknown as {
    methods: {
      startRound: () => {
        accounts: (a: Record<string, PublicKey>) => {
          rpc: () => Promise<string>;
        };
      };
    };
    account: {
      gameState: { fetch: (pda: PublicKey) => Promise<unknown> };
    };
  };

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

  // Phases already run, keyed "<phase>@YYYY-MM-DD-HH:MM" (slot occurrence).
  const done = new Set<string>();

  let running = true;

  async function fetchSeed(): Promise<bigint | null> {
    const info = await conn.getAccountInfo(seedVaultPDA, "confirmed");
    if (!info || info.data.length < 72) return null;
    return Buffer.from(info.data).readBigUInt64LE(64);
  }

  async function isRoundActive(): Promise<boolean> {
    const gameRaw = await program.account.gameState.fetch(gameStatePDA);
    return (gameRaw as unknown as { isActive: boolean }).isActive;
  }

  async function fireStart(slot: string): Promise<void> {
    const gameRaw = await program.account.gameState.fetch(gameStatePDA);
    const game = gameRaw as unknown as {
      round: BN;
      isActive: boolean;
      minBuy: BN;
    };

    if (game.isActive) {
      const reason = `round ${game.round.toString()} already active. No-op.`;
      log(`scheduler[${slot}]: ${reason}`);
      await telegram.onSchedulerSkipped(slot, reason);
      return;
    }

    const seed = await fetchSeed();
    if (seed === null) {
      const reason = `seed_vault not found. Aborting.`;
      log(`scheduler[${slot}]: ${reason}`);
      await telegram.onSchedulerSkipped(slot, reason);
      return;
    }
    const minBuy = BigInt(game.minBuy.toString());
    if (seed < minBuy) {
      const reason =
        `seed balance ${formatCat(seed)} $CATCOIN is below min_buy ` +
        `${formatCat(minBuy)} $CATCOIN. Top up the seed vault and reschedule.`;
      log(`scheduler[${slot}]: ${reason}`);
      await telegram.onSchedulerSkipped(slot, reason);
      return;
    }

    log(`scheduler[${slot}]: firing start_round (round=${game.round.toString()}, seed=${formatCat(seed)} $CATCOIN)`);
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
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      log(`scheduler[${slot}]: start_round ok ${tx}`);
      await telegram.onScheduleFired(slot, tx);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log(`scheduler[${slot}]: start_round FAILED: ${msg}`);
      await telegram.onSchedulerSkipped(slot, `start_round failed: ${msg}`);
    }
  }

  async function runPhase(phase: Phase, slotLabel: string): Promise<void> {
    if (phase === "start") {
      await fireStart(slotLabel);
      return;
    }
    const tag = phase === "pre30" ? "T-30" : "T-5";
    if (await isRoundActive()) {
      log(`scheduler: ${tag} for ${slotLabel} skipped, previous round still active`);
      return;
    }
    log(`scheduler: ${tag} pre-announce for ${slotLabel}`);
    if (phase === "pre30") await telegram.onSchedulePre30(slotLabel);
    else await telegram.onSchedulePre5(slotLabel);
  }

  /** Run every phase that is due and not yet done. */
  async function tick(): Promise<void> {
    const now = Date.now();

    for (const slot of slots) {
      const slotLabel = fmtSlot(slot.h, slot.m);

      // A phase target can sit on a different UTC day than "now" (the
      // T-30 of a 00:10 slot is 23:40 the day before, and the catch-up
      // window of a 23:59 slot runs past midnight), so check the slot's
      // occurrences yesterday, today and tomorrow.
      for (const dayOffset of [-1, 0, 1]) {
        const day = new Date(now + dayOffset * DAY_MS);
        const slotMs = Date.UTC(
          day.getUTCFullYear(),
          day.getUTCMonth(),
          day.getUTCDate(),
          slot.h,
          slot.m,
        );
        const occurrence = `${utcDate(slotMs)}-${slotLabel}`;

        for (const { phase, leadMs } of PHASES) {
          const late = now - (slotMs - leadMs);
          if (late < 0 || late >= CATCH_UP_MS) continue;
          const key = `${phase}@${occurrence}`;
          if (done.has(key)) continue;
          try {
            await runPhase(phase, slotLabel);
            done.add(key);
          } catch (err) {
            log(
              `scheduler[${slotLabel}]: ${phase} failed, retrying next tick: ${
                err instanceof Error ? err.message : String(err)
              }`,
            );
          }
        }
      }
    }

    // Forget occurrences older than 48h to keep memory bounded.
    for (const key of done) {
      const date = key.slice(key.indexOf("@") + 1, key.indexOf("@") + 11);
      if (now - Date.parse(`${date}T00:00:00Z`) > 2 * DAY_MS) done.delete(key);
    }
  }

  // Sleep to the next UTC minute boundary before every tick, so ticks
  // stay aligned no matter how long the previous one took.
  const loop = async (): Promise<void> => {
    while (running) {
      await sleep(msUntilNextMinute());
      if (!running) break;
      try {
        await tick();
      } catch (err) {
        log(
          `scheduler: tick error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    log("scheduler: stopped");
  };

  void loop();

  return {
    stop: () => {
      running = false;
    },
  };
}
