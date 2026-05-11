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

function fakeSig(seed: number): string {
	// 88 char fake signature. The store dedupes on signature, so we
	// just need stable distinct strings.
	return ('SIM' + seed.toString(36).padStart(85, '0')).slice(0, 88);
}

export function startSimulator(): () => void {
	const now = Math.floor(Date.now() / 1000);
	const deadline = now + 180; // 3 minutes left
	const round = 12;
	const entryCount = 47;
	const potAmount = display(14500);
	const seedAmount = display(1250);

	gameStore.setGameState({
		lastBuyer: new PublicKey(FAKE_PLAYERS[0]),
		deadline,
		potAmount,
		seedAmount,
		entryCount,
		round,
		isActive: true,
	});
	gameStore.setVaultBalance(potAmount);
	gameStore.setSeedVaultBalance(seedAmount);
	gameStore.setLoading(false);

	// Seed the feed with 8 recent entries. Most recent first matches
	// the live feed conventions.
	feedStore.setEntries(
		Array.from({ length: 8 }, (_, i) => ({
			player: FAKE_PLAYERS[i % FAKE_PLAYERS.length],
			round,
			entryCount: entryCount - i,
			potAmount: potAmount - i * display(1000),
			timerReset: 30 + i * 2,
			timestamp: now - i * 12,
			txSignature: fakeSig(i),
		}))
	);

	// Inject a new entry every 18 seconds so the timer keeps resetting
	// and the queue keeps refreshing visually. Resets the deadline
	// each time so the round never actually expires while you're
	// looking at it.
	let counter = 100;
	const tick = setInterval(() => {
		const t = Math.floor(Date.now() / 1000);
		const playerIdx = counter % FAKE_PLAYERS.length;
		const player = FAKE_PLAYERS[playerIdx];
		const newEntryCount = entryCount + (counter - 99);
		const newPot = potAmount + (counter - 99) * display(1000);

		gameStore.setGameState({
			lastBuyer: new PublicKey(player),
			deadline: t + 90, // reset 90s from now
			potAmount: newPot,
			seedAmount,
			entryCount: newEntryCount,
			round,
			isActive: true,
		});
		gameStore.setVaultBalance(newPot);
		feedStore.addEntry({
			player,
			round,
			entryCount: newEntryCount,
			potAmount: newPot,
			timerReset: 28,
			timestamp: t,
			txSignature: fakeSig(counter),
		});
		counter++;
	}, 18000);

	return () => clearInterval(tick);
}
