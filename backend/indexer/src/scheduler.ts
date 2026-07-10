/**
 * Round scheduler.
 *
 * Fires start_round on a fixed daily UTC schedule so rounds happen at
 * predictable times the community can plan around (per the kr105
 * feedback that "not knowing when the next round starts" was killing
 * momentum).
 *
 * Config model:
 *   - `slots`: list of "HH:MM" UTC times. Each repeats daily.
 *   - At (slot - 30 min): if no round is active, post a Telegram
 *     pre-announcement. If a round is still running we skip silently so
 *     the feed doesn't tease a round that can't start yet.
 *   - At (slot - 5 min): same guard as T-30.
 *   - At (slot): read game state. If inactive AND seed_vault >= min_buy,
 *     fire start_round signed by the same operator hot key the cranker
 *     uses. Otherwise post a skipped-notification to Telegram so the
 *     operator sees the miss and can intervene.
 *
 * Dedupe:
 *   - Each slot has a fingerprint "YYYY-MM-DD-HH:MM". Each phase
 *     (pre30 / pre5 / fire) is fingerprint-scoped so a restart inside
 *     the same minute does not double-post or double-fire.
 *
 * Coexistence with the cranker:
 *   - The cranker may be configured with autoStartRound=true for
 *     devnet or quick-loop testing. On mainnet we expect
 *     autoStartRound=false and the scheduler to drive start_round.
 *     This scheduler does NOT settle rounds. that's still the
 *     cranker's job.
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const BN: new (n: number | string) => { toNumber(): number; toString(): string } = (anchor as any).BN;
type BN = { toNumber(): number; toString(): string };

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

/** Utility: today's date in UTC as "YYYY-MM-DD". */
function utcDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Tomorrow's date in UTC as "YYYY-MM-DD". */
function utcTomorrow(d: Date): string {
  const t = new Date(d.getTime() + 86_400_000);
  return t.toISOString().slice(0, 10);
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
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

  // Per-fingerprint dedupe sets. Each phase is tracked separately so an
  // ops restart in minute N doesn't skip a phase it missed in minute N-1.
  const firedPre30 = new Set<string>();
  const firedPre5 = new Set<string>();
  const firedStart = new Set<string>();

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

  /** Check every minute, fire the appropriate phase exactly once per slot. */
  async function tick(): Promise<void> {
    const now = new Date();
    const nowH = now.getUTCHours();
    const nowM = now.getUTCMinutes();

    for (const slot of slots) {
      const slotLabel = fmtSlot(slot.h, slot.m);

      // Minute-of-day arithmetic (UTC).
      const slotMin = slot.h * 60 + slot.m;
      const nowMin = nowH * 60 + nowM;
      // Minutes-until-slot considering the slot may already be past today
      // (in which case it belongs to tomorrow). We care about T-30, T-5,
      // and T-0. Anything else is ignored.
      const diffToday = slotMin - nowMin;
      const diffTomorrow = slotMin + 1440 - nowMin;
      const diff = diffToday >= 0 ? diffToday : diffTomorrow;
      const slotDateStr = diffToday >= 0 ? utcDate(now) : utcTomorrow(now);
      const fp = `${slotDateStr}-${slotLabel}`;

      if (diff === 30 && !firedPre30.has(fp)) {
        firedPre30.add(fp);
        if (await isRoundActive()) {
          log(
            `scheduler: T-30 for ${slotLabel} skipped, previous round still active`,
          );
        } else {
          log(`scheduler: T-30 pre-announce for ${slotLabel}`);
          await telegram.onSchedulePre30(slotLabel);
        }
      } else if (diff === 5 && !firedPre5.has(fp)) {
        firedPre5.add(fp);
        if (await isRoundActive()) {
          log(
            `scheduler: T-5 for ${slotLabel} skipped, previous round still active`,
          );
        } else {
          log(`scheduler: T-5 pre-announce for ${slotLabel}`);
          await telegram.onSchedulePre5(slotLabel);
        }
      } else if (diff === 0 && !firedStart.has(fp)) {
        firedStart.add(fp);
        await fireStart(slotLabel);
      }
    }

    // Garbage collect dedupe sets that are older than 48h to keep
    // memory bounded.
    for (const set of [firedPre30, firedPre5, firedStart]) {
      for (const fp of set) {
        const d = fp.slice(0, 10);
        const age = Date.now() - new Date(d + "T00:00:00Z").getTime();
        if (age > 48 * 3600 * 1000) set.delete(fp);
      }
    }
  }

  // Poll once per minute, aligned to the top of the next minute so
  // phase detection uses fresh wall-clock reads.
  const loop = async (): Promise<void> => {
    // Align first tick to the top of the next minute.
    const now = new Date();
    const wait = (60 - now.getUTCSeconds()) * 1000 - now.getUTCMilliseconds();
    await sleep(wait);

    while (running) {
      try {
        await tick();
      } catch (err) {
        log(
          `scheduler: tick error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      await sleep(60_000);
    }
    log("scheduler: stopped");
  };

  loop();

  return {
    stop: () => {
      running = false;
    },
  };
}
