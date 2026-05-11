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

const DECIMALS = 6;
const display = (n: number) => n * 10 ** DECIMALS;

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
}

let state: SimState = {
	round: 12,
	entryCount: 47,
	pot: display(14500),
	seed: display(1250),
	sigCounter: 0,
	botCursor: 0,
};

function fakeSig(prefix: string): string {
	state.sigCounter += 1;
	// The unique counter has to live at the front of the string,
	// otherwise the padding rolls the differentiator past the
	// 88-char slice and every signature collapses to the same value.
	const tag = `${prefix}${state.sigCounter.toString(36)}`;
	return (tag + '0'.repeat(88 - tag.length)).slice(0, 88);
}

function pushEntry(player: string): void {
	const t = Math.floor(Date.now() / 1000);
	state.entryCount += 1;
	state.pot += display(1000);

	gameStore.setGameState({
		lastBuyer: new PublicKey(player),
		deadline: t + 90,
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
		timerReset: 28,
		timestamp: t,
		txSignature: fakeSig(player === SIM_YOU_KEY ? 'YOU' : 'SIM'),
	});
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
	state = {
		round: 12,
		entryCount: 47,
		pot: display(14500),
		seed: display(1250),
		sigCounter: 0,
		botCursor: 0,
	};

	gameStore.setGameState({
		lastBuyer: new PublicKey(FAKE_PLAYERS[0]),
		deadline: now + 180,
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

	// Every 18 seconds a bot enters, rotating through the fake players.
	// The user's manual entries (via StickyCTA) interleave with these,
	// so dethrones happen both ways.
	const tick = setInterval(() => {
		state.botCursor = (state.botCursor + 1) % FAKE_PLAYERS.length;
		pushEntry(FAKE_PLAYERS[state.botCursor]);
	}, 18000);

	return () => clearInterval(tick);
}
