import { PublicKey } from '@solana/web3.js';

/**
 * Environment-driven runtime configuration.
 *
 * Values come from Vite env vars (`VITE_*`) at build time. Fallbacks
 * match the mainnet deployment so local `vite dev` against mainnet
 * works without any .env. For devnet, use `.env.devnet` (committed as
 * a template) or set the vars in Cloudflare Pages per branch.
 */

// Vite exposes env vars via import.meta.env; fall back to production
// values so an empty .env still produces a working app.
const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env ?? {};

export const CLUSTER = env.VITE_CLUSTER ?? 'mainnet';

export const PROGRAM_ID = new PublicKey(
	env.VITE_PROGRAM_ID ?? '9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286'
);

export const TOKEN_MINT = new PublicKey(
	env.VITE_TOKEN_MINT ?? 'HzrKQBgrAXyhNAs8Tgy4ZjvHoE9DKPaYw96zZkUpYwav'
);

export const DECIMALS = 6;
export const MIN_BUY = 1000 * 10 ** DECIMALS;
export const ENTRY_FEE_DISPLAY = '1,000';

export const BASE_TIME_EXTENSION = 600;
export const MIN_TIME_EXTENSION = 30;
export const DECAY_RATE_BPS = 200;
export const WINNER_FEE_BPS = 9000; // 90%
export const SEED_FEE_BPS = 500; // 5%
export const BURN_FEE_BPS = 500; // 5% burned permanently

// RPC endpoints — default to mainnet-beta, override via env for devnet
// or a private provider (Helius / Triton / QuickNode).
export const RPC_URL = env.VITE_RPC_URL ?? 'https://api.mainnet-beta.solana.com';
export const WS_URL = env.VITE_RPC_WS_URL ?? 'wss://api.mainnet-beta.solana.com';

// Base URL of the read-only API for historical data.
// Empty string means "skip API calls" (history store falls back to mock).
export const API_BASE = env.VITE_API_BASE ?? '';

// Block explorer — defaults to solscan, switches to ?cluster=devnet when
// the app is configured for devnet so "view tx" links work end-to-end.
export const SOLSCAN_BASE = 'https://solscan.io';
export const EXPLORER_CLUSTER_SUFFIX = CLUSTER === 'devnet' ? '?cluster=devnet' : '';

// Countdown urgency thresholds (in whole seconds remaining)
// Used by CountdownTimer to drive the tick/tock pacing.
export const TICK_NORMAL_FROM = 30;
export const TICK_NORMAL_TO = 11;
export const TICK_URGENT_FROM = 10;
export const TICK_URGENT_TO = 1;

// Trade links
export const TRADE_LINKS = {
	pumpfun: `https://pump.fun/coin/${TOKEN_MINT.toBase58()}`,
	axiom: `https://axiom.trade/t/${TOKEN_MINT.toBase58()}`,
	dexscreener: `https://dexscreener.com/solana/${TOKEN_MINT.toBase58()}`,
	birdeye: `https://birdeye.so/token/${TOKEN_MINT.toBase58()}?chain=solana`
};

// PDA derivation
export function findGameStatePDA(): [PublicKey, number] {
	return PublicKey.findProgramAddressSync(
		[Buffer.from('game'), TOKEN_MINT.toBuffer()],
		PROGRAM_ID
	);
}

export function findVaultPDA(gameState: PublicKey): [PublicKey, number] {
	return PublicKey.findProgramAddressSync(
		[Buffer.from('vault'), gameState.toBuffer()],
		PROGRAM_ID
	);
}

export function findSeedVaultPDA(gameState: PublicKey): [PublicKey, number] {
	return PublicKey.findProgramAddressSync(
		[Buffer.from('seed_vault'), gameState.toBuffer()],
		PROGRAM_ID
	);
}
