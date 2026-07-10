/**
 * Dev-only simulator. Activated via `?sim=1` on /arena.
 *
 * Pushes a fake active round into the game/feed stores so the UI can
 * be exercised without a live mainnet round. The layout gate must
 * also skip the real subscription path so the simulator's writes
 * are not overwritten.
 *
 * Everything is deterministic and visual-only. No transactions,
 * no wallet interactions.
 */

import { PublicKey } from '@solana/web3.js';
import { gameStore } from '$lib/stores/game';
import { feedStore } from '$lib/stores/feed';
import { settlementStore } from '$lib/stores/settlement';

const DECIMALS = 6;
const display = (n: number) => n * 10 ** DECIMALS;

// Sim timer model. Mirrors the on-chain decay shape (12% per entry,
// 5s floor) but with a shorter base so a single round fits in a
// reasonable testing window. The real chain starts each round at
// 180s; the sim starts at 60s.
const SIM_BASE_RESET = 60;
const SIM_DECAY_BPS = 1200;
const SIM_FLOOR = 5;
const SIM_BOT_INTERVAL_MS = 10000;
const SIM_SETTLE_PAUSE_MS = 8000;
const SIM_NEW_ROUND_DELAY_MS = 1500;
// 60% to the winner, 20% to the held-time incentive pool, 10% seeds the
// next round, 10% burned forever. Same split as the on-chain
// WINNER_FEE_BPS/BURN_FEE_BPS.
const SIM_WINNER_BPS = 6000;
const SIM_BURN_BPS = 1000;

function simResetFor(entriesSinceStart: number): number {
	if (entriesSinceStart >= 40) return SIM_FLOOR;
	let r = SIM_BASE_RESET;
	for (let i = 0; i < entriesSinceStart; i++) {
		r = Math.floor((r * (10000 - SIM_DECAY_BPS)) / 10000);
		if (r <= SIM_FLOOR) return SIM_FLOOR;
	}
	return Math.max(SIM_FLOOR, r);
}

// A handful of valid-looking base58 pubkeys for fake players. These
// are real keypairs that nobody controls; using them avoids triggering
// any wallet adapter heuristics that could surface a real account.
const FAKE_PLAYERS = [
	'7xKXtg2CW3krEexkXkmkLnv5ZycH6kUm9HRr6QFTZ8Cv',
	'GjwcWFQYzemBtpUoN5fMAP2FZviTtMRWCmrppGuTthJS',
	'5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1',
	'9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM',
	'CkfatrkMHhYZrjbzVAayrvjpkXq6Sk8DJjpDUH4DhFqp',
	'HzpwDqYNeC2yYrG48Q5KSAUq7L2vp8GMjAcXuKJoQ7p4',
	'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
	'So11111111111111111111111111111111111111112',
];

// The pubkey used when the human clicks Enter in sim mode. Derived
// from a stable 32-byte buffer so the value is guaranteed valid and
// reproducible across reloads. Distinct from the FAKE_PLAYERS list
// so the cat throne flips between "you" and the bots cleanly.
const SIM_YOU_BYTES = new Uint8Array(32).fill(42);
SIM_YOU_BYTES[0] = 0x59; // 'Y' for "you"; cosmetic
export const SIM_YOU_PUBKEY = new PublicKey(SIM_YOU_BYTES);
export const SIM_YOU_KEY = SIM_YOU_PUBKEY.toBase58();

interface SimState {
	round: number;
	entryCount: number;
	pot: number;
	seed: number;
	sigCounter: number;
	botCursor: number;
	// Separate from entryCount: counts how many entries the sim has
	// processed since the round started. Drives the timer decay so
	// the reset starts at SIM_BASE_RESET and shrinks per entry.
	entriesSinceStart: number;
	// Mirrored locally so the bot tick can detect expiry without
	// subscribing to gameStore.
	deadline: number;
	isActive: boolean;
	lastBuyerKey: string;
}

let state: SimState = freshState();
let pendingSettle: ReturnType<typeof setTimeout> | null = null;
let pendingNewRound: ReturnType<typeof setTimeout> | null = null;

function freshState(): SimState {
	return {
		round: 12,
		entryCount: 47,
		pot: display(14500),
		seed: display(1250),
		sigCounter: 0,
		botCursor: 0,
		entriesSinceStart: 0,
		deadline: 0,
		isActive: false,
		lastBuyerKey: '',
	};
}

function fakeSig(prefix: string): string {
	state.sigCounter += 1;
	// The unique counter has to live at the front of the string,
	// otherwise the padding rolls the differentiator past the
	// 88-char slice and every signature collapses to the same value.
	const tag = `${prefix}${state.sigCounter.toString(36)}`;
	return (tag + '0'.repeat(88 - tag.length)).slice(0, 88);
}

function pushEntry(player: string): void {
	// Guard: if the round is over, never resurrect it. This keeps the
	// bot tick from re-entering a settled round.
	if (!state.isActive) return;
	const t = Math.floor(Date.now() / 1000);
	// If the deadline already passed, settle instead of entering.
	if (state.deadline > 0 && t > state.deadline) {
		settleRound();
		return;
	}
	state.entryCount += 1;
	state.entriesSinceStart += 1;
	state.pot += display(1000);
	state.lastBuyerKey = player;
	state.deadline = t + simResetFor(state.entriesSinceStart);
	const reset = state.deadline - t;

	gameStore.setGameState({
		lastBuyer: new PublicKey(player),
		deadline: state.deadline,
		potAmount: state.pot,
		seedAmount: state.seed,
		entryCount: state.entryCount,
		round: state.round,
		isActive: true,
	});
	gameStore.setVaultBalance(state.pot);
	feedStore.addEntry({
		player,
		round: state.round,
		entryCount: state.entryCount,
		potAmount: state.pot,
		timerReset: reset,
		timestamp: t,
		txSignature: fakeSig(player === SIM_YOU_KEY ? 'YOU' : 'SIM'),
	});
}

function settleRound(): void {
	if (!state.isActive) return;
	if (!state.lastBuyerKey) return;

	const winner = state.lastBuyerKey;
	const winnerPayout = Math.floor((state.pot * SIM_WINNER_BPS) / 10000);
	const burnCut = Math.floor((state.pot * SIM_BURN_BPS) / 10000);
	const seedCut = state.pot - winnerPayout - burnCut;
	const endedRound = state.round;
	const totalEntries = state.entryCount;

	// Push a RoundWon record so the Flag's settled branch can render
	// the winner address + payout + meta line.
	settlementStore.record({
		round: endedRound,
		winner,
		winnerPayout,
		seedAmount: seedCut,
		finalPot: state.pot,
		seedCut,
		burnCut,
		totalEntries,
		txSignature: fakeSig('STL'),
		observedAt: Date.now(),
	});

	// On-chain claim_pot bumps game.round on the same instruction.
	// Mirror that so the UI sees justEndedRound = round - 1.
	state.round = endedRound + 1;
	state.isActive = false;
	state.deadline = 0;
	state.seed = seedCut;
	state.pot = 0;
	state.lastBuyerKey = '';

	gameStore.setGameState({
		lastBuyer: PublicKey.default,
		deadline: 0,
		potAmount: 0,
		seedAmount: state.seed,
		entryCount: 0,
		round: state.round,
		isActive: false,
	});
	gameStore.setVaultBalance(0);
	gameStore.setSeedVaultBalance(state.seed);

	if (pendingNewRound) clearTimeout(pendingNewRound);
	pendingNewRound = setTimeout(startNextRound, SIM_SETTLE_PAUSE_MS);
}

function startNextRound(): void {
	pendingNewRound = null;
	const startingPot = state.seed;
	state.entryCount = 0;
	state.entriesSinceStart = 0;
	state.pot = startingPot;
	state.seed = 0;
	state.isActive = true;
	state.deadline = 0; // waiting for first entry
	state.lastBuyerKey = '';

	feedStore.setEntries([]);
	gameStore.setGameState({
		lastBuyer: PublicKey.default,
		deadline: 0,
		potAmount: state.pot,
		seedAmount: 0,
		entryCount: 0,
		round: state.round,
		isActive: true,
	});
	gameStore.setVaultBalance(state.pot);
	gameStore.setSeedVaultBalance(0);

	// Kick off the first entry shortly so the timer starts ticking
	// without leaving the user stuck in "Waiting for first entry"
	// indefinitely.
	if (pendingSettle) clearTimeout(pendingSettle);
	pendingSettle = setTimeout(() => {
		state.botCursor = (state.botCursor + 1) % FAKE_PLAYERS.length;
		pushEntry(FAKE_PLAYERS[state.botCursor]);
	}, SIM_NEW_ROUND_DELAY_MS);
}

/**
 * Triggered by the StickyCTA click handler in sim mode. Pushes a
 * synthetic entry from the "you" pseudo-wallet. The cat throne flips
 * to the SIM_YOU pubkey, the queue gets a new head, the deadline
 * resets, and the entry count and pot both bump. No transaction, no
 * wallet adapter call.
 */
export function triggerSimEntryAsYou(): void {
	pushEntry(SIM_YOU_KEY);
}

export function startSimulator(): () => void {
	const now = Math.floor(Date.now() / 1000);

	// Reset module state so reloading the page is deterministic.
	state = freshState();
	state.isActive = true;
	state.deadline = now + simResetFor(0);
	state.lastBuyerKey = FAKE_PLAYERS[0];

	gameStore.setGameState({
		lastBuyer: new PublicKey(FAKE_PLAYERS[0]),
		deadline: state.deadline,
		potAmount: state.pot,
		seedAmount: state.seed,
		entryCount: state.entryCount,
		round: state.round,
		isActive: true,
	});
	gameStore.setVaultBalance(state.pot);
	gameStore.setSeedVaultBalance(state.seed);
	gameStore.setLoading(false);

	// Seed the feed with 8 recent entries. Most recent first matches
	// the live feed conventions.
	feedStore.setEntries(
		Array.from({ length: 8 }, (_, i) => ({
			player: FAKE_PLAYERS[i % FAKE_PLAYERS.length],
			round: state.round,
			entryCount: state.entryCount - i,
			potAmount: state.pot - i * display(1000),
			timerReset: 30 + i * 2,
			timestamp: now - i * 12,
			txSignature: fakeSig('SEED'),
		}))
	);

	// Bot tick. Either enters or settles depending on whether the
	// deadline has passed. settleRound clears isActive and schedules
	// startNextRound; the tick keeps firing on its own cadence and
	// no-ops while !isActive.
	const tick = setInterval(() => {
		const t = Math.floor(Date.now() / 1000);
		if (!state.isActive) return;
		if (state.deadline > 0 && t > state.deadline) {
			settleRound();
			return;
		}
		state.botCursor = (state.botCursor + 1) % FAKE_PLAYERS.length;
		pushEntry(FAKE_PLAYERS[state.botCursor]);
	}, SIM_BOT_INTERVAL_MS);

	return () => {
		clearInterval(tick);
		if (pendingSettle) clearTimeout(pendingSettle);
		if (pendingNewRound) clearTimeout(pendingNewRound);
	};
}
