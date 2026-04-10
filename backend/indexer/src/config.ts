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
  // Exactly one of these two must be set when the settlement bot is on.
  // Path is the dev convenience (points at the JSON keyfile used by the
  // ops scripts); B58 is what we'll ship to prod (injected as a secret).
  operatorHotKeyPath: string | null;
  operatorHotKeyB58: string | null;
  settlementGraceSec: number;
  settlementPollMs: number;
  reconcileIntervalMs: number;
  statsRefreshIntervalMs: number;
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
  };
}
