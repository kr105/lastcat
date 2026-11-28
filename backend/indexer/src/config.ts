/**
 * Runtime configuration loaded from environment variables.
 *
 * Fails fast on missing required vars so the indexer never silently runs
 * against the wrong cluster or writes to the wrong database.
 */

import { PublicKey } from "@solana/web3.js";

export type Cluster = "devnet" | "mainnet";

export interface IndexerConfig {
  cluster: Cluster;
  rpcUrl: string;
  rpcWsUrl: string;
  programId: PublicKey;
  tokenMint: PublicKey;
  databaseUrl: string;
  enableSettlementBot: boolean;
  // When true the cranker, after settling an expired round, also fires
  // start_round to roll the game forward on the next poll tick. When
  // false the cranker settles and stops, leaving the next round for a
  // human to start manually (ops/scripts/mainnet-start-round.ts or
  // equivalent). Default: false. Mainnet runs manual so round kick-offs
  // can be tied to announcements; devnet/dev loops can opt in.
  autoStartRound: boolean;
  // At least one of these must be set when the settlement bot or the
  // scheduler is on; the path wins if both are set. Path is the dev
  // convenience (points at the JSON keyfile used by the ops scripts);
  // B58 is what prod uses (injected as a secret).
  operatorHotKeyPath: string | null;
  operatorHotKeyB58: string | null;
  settlementGraceSec: number;
  settlementPollMs: number;
  reconcileIntervalMs: number;
  statsRefreshIntervalMs: number;

  // Telegram announcements. When enabled the indexer posts round
  // lifecycle events (started / first entry / won) and scheduler notices
  // to the configured chat. When disabled (default) all Telegram calls
  // are no-ops.
  enableTelegram: boolean;
  telegramBotToken: string | null;
  telegramChatId: string | null;
  siteUrl: string;
  solscanBase: string;

  // Scheduler fires start_round at fixed UTC times. Comma-separated
  // HH:MM slots. Empty list = scheduler off. Each slot also emits
  // T-30 and T-5 pre-announcements through Telegram.
  enableScheduler: boolean;
  scheduledStartsUtc: string[];
}

function required(key: string): string {
  const value = process.env[key];
  if (!value || value.trim() === "") {
    throw new Error(`Missing required env var: ${key}`);
  }
  return value;
}

function optional(key: string, fallback: string): string {
  const value = process.env[key];
  return value && value.trim() !== "" ? value : fallback;
}

function parseCluster(value: string): Cluster {
  if (value === "devnet" || value === "mainnet") return value;
  throw new Error(`Invalid CLUSTER: ${value} (must be devnet|mainnet)`);
}

function parseBool(value: string): boolean {
  return value === "true" || value === "1";
}

function parseInt10(key: string, value: string): number {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`Invalid integer for ${key}: ${value}`);
  }
  return n;
}

export function loadConfig(): IndexerConfig {
  const cluster = parseCluster(required("CLUSTER"));
  const enableBot = parseBool(optional("ENABLE_SETTLEMENT_BOT", "false"));

  // Operator key: accept either a path to a JSON keyfile (dev) or the
  // base58-encoded secret (prod). When the bot is enabled at least one
  // must be set; otherwise both are allowed to be null.
  const operatorHotKeyPath =
    optional("OPERATOR_HOT_KEY_PATH", "") || null;
  const operatorHotKeyB58 =
    optional("OPERATOR_HOT_KEY_B58", "") || null;
  if (enableBot && !operatorHotKeyPath && !operatorHotKeyB58) {
    throw new Error(
      "ENABLE_SETTLEMENT_BOT=true but neither OPERATOR_HOT_KEY_PATH nor OPERATOR_HOT_KEY_B58 is set",
    );
  }

  return {
    cluster,
    rpcUrl: required("HELIUS_RPC_URL"),
    rpcWsUrl: required("HELIUS_RPC_WS_URL"),
    programId: new PublicKey(required("PROGRAM_ID")),
    tokenMint: new PublicKey(required("TOKEN_MINT")),
    databaseUrl: required("DATABASE_URL"),
    enableSettlementBot: enableBot,
    autoStartRound: parseBool(optional("ENABLE_AUTO_START_ROUND", "false")),
    operatorHotKeyPath,
    operatorHotKeyB58,
    settlementGraceSec: parseInt10(
      "SETTLEMENT_GRACE_SEC",
      optional("SETTLEMENT_GRACE_SEC", "5"),
    ),
    settlementPollMs: parseInt10(
      "SETTLEMENT_POLL_MS",
      optional("SETTLEMENT_POLL_MS", "5000"),
    ),
    reconcileIntervalMs: parseInt10(
      "RECONCILE_INTERVAL_MS",
      optional("RECONCILE_INTERVAL_MS", "30000"),
    ),
    statsRefreshIntervalMs: parseInt10(
      "STATS_REFRESH_INTERVAL_MS",
      optional("STATS_REFRESH_INTERVAL_MS", "30000"),
    ),

    enableTelegram: parseBool(optional("ENABLE_TELEGRAM_BOT", "false")),
    telegramBotToken: optional("TELEGRAM_BOT_TOKEN", "") || null,
    telegramChatId: optional("TELEGRAM_CHAT_ID", "") || null,
    siteUrl: optional("SITE_URL", "https://lastcatstanding.net"),
    solscanBase: optional("SOLSCAN_BASE", "https://solscan.io"),

    enableScheduler: parseBool(optional("ENABLE_SCHEDULER", "false")),
    scheduledStartsUtc: optional("SCHEDULED_STARTS_UTC", "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0),
  };
}
