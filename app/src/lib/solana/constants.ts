import { PublicKey } from '@solana/web3.js';

/**
 * Environment-driven runtime configuration.
 *
 * Values come from Vite env vars (`VITE_*`, typed in app.d.ts) at build
 * time. Fallbacks target mainnet through the public RPC with no history
 * API, so `npm run dev` without a .env shows live mainnet state and mock
 * history. For devnet, copy `.env.example` to `.env.devnet` and run
 * `npm run dev:devnet` (Vite loads `.env.[mode]`), or set the vars per
 * branch in Cloudflare Pages.
 */

const env = import.meta.env;

export const CLUSTER = env.VITE_CLUSTER ?? 'mainnet';

export const PROGRAM_ID = new PublicKey(
	env.VITE_PROGRAM_ID ?? '9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286'
);

export const TOKEN_MINT = new PublicKey(
	env.VITE_TOKEN_MINT ?? '5gTPspC2ricuGWiYQ4Ghausg8fsq7uCrGgSVACatcoin'
);

// The token program that owns TOKEN_MINT is resolved at runtime (in
// actions.ts and balance.ts) by reading the mint account's owner, so the
// same build works whether $CATCOIN is classic SPL Token or Token-2022.
// The contract is program-agnostic for the same reason (it uses
// anchor_spl::token_interface).

export const DECIMALS = 6;
export const ENTRY_FEE_DISPLAY = '1,000';

// Entry fee in raw token units. Mirrors the on-chain min_buy
// (1000 * 10^DECIMALS) defined once at initialize_game. Shared so the
// CTA, the dethrone alert, and the pre-flight checks all agree.
export const ENTRY_FEE_RAW = 1000 * 10 ** DECIMALS;

// Minimum SOL (in lamports) a wallet must hold before we let it sign an
// entry. The base fee is ~5,000 lamports, but a system account left below
// the rent-exempt minimum (~890,880 lamports) is what triggers Phantom's
// "insufficient funds for rent" warning. 0.001 SOL clears fee + rent-exempt
// minimum with headroom, and sits ~200x above the real per-entry fee, which
// is why SOL needs no pending-debit accounting (see pendingDebits.ts).
export const MIN_SOL_LAMPORTS = 1_000_000;

// Mirrors of the on-chain constants in programs/last-cat-standing/src/lib.rs.
// Seed has no constant: it is the remainder after winner, pool and burn.
export const MIN_TIME_EXTENSION = 5;
export const DECAY_RATE_BPS = 1200;
export const WINNER_FEE_BPS = 6000;
export const POOL_FEE_BPS = 2000;
export const BURN_FEE_BPS = 1000;

// RPC endpoints: default to mainnet-beta, override via env for devnet
// or a private provider (Helius / Triton / QuickNode).
export const RPC_URL = env.VITE_RPC_URL ?? 'https://api.mainnet-beta.solana.com';
export const WS_URL = env.VITE_RPC_WS_URL ?? 'wss://api.mainnet-beta.solana.com';

// Base URL of the read-only API for historical data. Empty disables API
// calls; in `vite dev` the history store then serves mock rounds.
export const API_BASE = env.VITE_API_BASE ?? '';

// Block explorer: Solscan.
export const SOLSCAN_BASE = 'https://solscan.io';

// Countdown urgency thresholds (in whole seconds remaining).
// Used by ArenaTimer to drive the tick/tock pacing.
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

export function findRoundStatsPDA(gameState: PublicKey): [PublicKey, number] {
	return PublicKey.findProgramAddressSync(
		[Buffer.from('round_stats'), gameState.toBuffer()],
		PROGRAM_ID
	);
}
