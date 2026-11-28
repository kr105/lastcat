/**
 * Live Solana subscriptions for the gameplay stores.
 *
 * Sources of truth:
 *   1. `onAccountChange(gameStatePDA)`: decoded as DecodedGameState,
 *      pushed into `gameStore`.
 *   2. `onAccountChange(roundStatsPDA)`: decoded as DecodedRoundStats,
 *      pushed into `roundStatsStore`.
 *   3. `onAccountChange(vaultAta)` / `onAccountChange(seedVaultAta)`:
 *      token account balances, the source of truth for pot and seed.
 *   4. `onLogs(programId)`: KeyPurchased events for the live feed
 *      (plus RoundWon, which records the settlement and refreshes history).
 *
 * On first call, `bootstrapLive()`:
 *   - Fetches the current GameState, round_stats, vault and seed_vault
 *     accounts via HTTP so the UI has data before the WS catches up.
 *   - Backfills the current round's entries from the indexer API into
 *     the feed store.
 *   - Subscribes to every stream above and wires their callbacks.
 *
 * Returns a teardown function that cleanly removes all subscriptions.
 * Call it from `+layout.svelte` on mount / destroy.
 */

import { PublicKey } from '@solana/web3.js';
import { Buffer } from 'buffer';
import { getConnection } from './connection';
import {
	API_BASE,
	findGameStatePDA,
	findRoundStatsPDA,
	findSeedVaultPDA,
	findVaultPDA,
	PROGRAM_ID
} from './constants';
import {
	decodeEventsFromLogs,
	decodeGameState,
	decodeRoundStats,
	type DecodedEvent,
	type DecodedGameState
} from './coder';
import { gameStore } from '$lib/stores/game';
import { feedStore } from '$lib/stores/feed';
import { historyStore } from '$lib/stores/history';
import { settlementStore } from '$lib/stores/settlement';
import { roundStatsStore } from '$lib/stores/roundStats';
import type { FeedEntry, GameState } from '$lib/types';

// ── DecodedGameState → frontend GameState adapter ──────────────────────────

/**
 * Map the wire-level decoded struct into the frontend's `GameState`
 * type. The frontend type only keeps the fields any component actually
 * reads. The full decoded struct has more (tokenMint, vault, minBuy,
 * operators, bumps) that nothing renders.
 */
function adapt(decoded: DecodedGameState): GameState {
	// deadline/potAmount/etc are bigint on the wire but `number` on the
	// frontend type. Values fit in Number precision for every realistic
	// scenario (pot_amount is at most u64, but pot is in lamports of a
	// 6-decimal token, vastly under 2^53). We still clamp for safety.
	const clamp = (b: bigint): number => {
		if (b > Number.MAX_SAFE_INTEGER) return Number.MAX_SAFE_INTEGER;
		if (b < Number.MIN_SAFE_INTEGER) return Number.MIN_SAFE_INTEGER;
		return Number(b);
	};

	return {
		lastBuyer: decoded.lastBuyer,
		deadline: clamp(decoded.deadline),
		potAmount: clamp(decoded.potAmount),
		seedAmount: clamp(decoded.seedAmount),
		entryCount: clamp(decoded.entryCount),
		round: clamp(decoded.round),
		isActive: decoded.isActive
	};
}

// ── Event → FeedEntry adapter ──────────────────────────────────────────────

function eventToFeedEntry(
	ev: Extract<DecodedEvent, { kind: 'KeyPurchased' }>,
	signature: string,
	blockTimeSec: number
): FeedEntry {
	return {
		player: ev.player.toBase58(),
		round: Number(ev.round),
		entryCount: Number(ev.entryCount),
		potAmount: Number(ev.potAmount),
		timerReset: Number(ev.timerReset),
		timestamp: blockTimeSec,
		txSignature: signature
	};
}

// ── Bootstrap ──────────────────────────────────────────────────────────────

export interface LiveHandle {
	teardown: () => Promise<void>;
}

export async function bootstrapLive(): Promise<LiveHandle> {
	const conn = getConnection();
	const [gameStatePDA] = findGameStatePDA();
	const [vaultPDA] = findVaultPDA(gameStatePDA);
	const [seedVaultPDA] = findSeedVaultPDA(gameStatePDA);
	const [roundStatsPDA] = findRoundStatsPDA(gameStatePDA);

	// 1. Prime the state with ONE getMultipleAccounts call covering the
	//    gameState PDA, vault ATA, seed vault ATA and the round_stats PDA,
	//    so first paint costs one RPC request instead of one per account.
	//    The coder already knows how to parse each account, so batching
	//    is free.
	let bootstrapRound: number | null = null;
	try {
		const infos = await conn.getMultipleAccountsInfo(
			[gameStatePDA, vaultPDA, seedVaultPDA, roundStatsPDA],
			'confirmed'
		);

		const gameStateInfo = infos[0];
		if (gameStateInfo?.data) {
			const decoded = decodeGameState(Buffer.from(gameStateInfo.data));
			const adapted = adapt(decoded);
			gameStore.setGameState(adapted);
			bootstrapRound = adapted.round;
		} else {
			gameStore.setError('GameState account not found. Program not initialized?');
			gameStore.setLoading(false);
		}

		// Token account amount lives at offset 64 (u64 LE) in the SPL
		// token layout; same decode path as the WS subscription below.
		const vaultInfo = infos[1];
		if (vaultInfo?.data && vaultInfo.data.length >= 72) {
			const amount = Buffer.from(vaultInfo.data).readBigUInt64LE(64);
			gameStore.setVaultBalance(Number(amount));
		}

		const seedVaultInfo = infos[2];
		if (seedVaultInfo?.data && seedVaultInfo.data.length >= 72) {
			const amount = Buffer.from(seedVaultInfo.data).readBigUInt64LE(64);
			gameStore.setSeedVaultBalance(Number(amount));
		}

		const roundStatsInfo = infos[3];
		if (roundStatsInfo?.data) {
			try {
				roundStatsStore.set(decodeRoundStats(Buffer.from(roundStatsInfo.data)));
			} catch {
				roundStatsStore.set(null);
			}
		} else {
			roundStatsStore.set(null);
		}
	} catch (err) {
		gameStore.setError(err instanceof Error ? err.message : 'Failed to load GameState');
		gameStore.setLoading(false);
	}

	// 2. Backfill the live feed for the *current* round from the backend
	//    API in one request instead of pulling raw signatures + txs from
	//    the RPC (one getTransaction call per entry). The indexer has
	//    these same entries in Postgres already; we just ask for them.
	//
	//    The onLogs WS subscription below still captures anything that
	//    happens after bootstrap, so the feed stays live even if this
	//    best-effort HTTP call fails.
	if (API_BASE && bootstrapRound !== null) {
		try {
				const res = await fetch(
					`${API_BASE}/api/rounds/${bootstrapRound}/entries?limit=50`
				);
			if (res.ok) {
				// API returns amounts as strings (u64-safe). Coerce at the
				// boundary so the store can keep using `number`.
				const raw = (await res.json()) as Array<{
					player: string;
					round: number;
					entryCount: number;
					potAmount: string;
					timerReset: number;
					timestamp: number;
					txSignature: string;
				}>;
				const feed: FeedEntry[] = raw.map((e) => ({
					player: e.player,
					round: e.round,
					entryCount: e.entryCount,
					potAmount: Number(e.potAmount),
					timerReset: e.timerReset,
					timestamp: e.timestamp,
					txSignature: e.txSignature
				}));
				// Indexer returns oldest → newest (entry_index ASC); the feed
				// store expects newest-first for rendering.
				feedStore.setEntries(feed.reverse());
			} else {
				// Backend replied non-OK: treat as empty so the feed stops
				// showing the loading spinner.
				feedStore.finishLoading();
			}
		} catch {
			// Best-effort. The live WS path keeps the feed populated even
			// if the indexer is momentarily unreachable.
			feedStore.finishLoading();
		}
	} else {
		// No API configured, or we never resolved the current round:
		// nothing to backfill, so stop pretending we're loading.
		feedStore.finishLoading();
	}

	// 3. Subscribe to GameState account changes.
	const gameStateSub = conn.onAccountChange(
		gameStatePDA,
		(acc) => {
			try {
				const decoded = decodeGameState(Buffer.from(acc.data));
				gameStore.setGameState(adapt(decoded));
			} catch (err) {
				console.error('GameState decode failed:', err);
			}
		},
		'confirmed'
	);

	const roundStatsSub = conn.onAccountChange(
		roundStatsPDA,
		(acc) => {
			try {
				roundStatsStore.set(decodeRoundStats(Buffer.from(acc.data)));
			} catch (err) {
				console.error('RoundStats decode failed:', err);
				roundStatsStore.set(null); // consistent with the bootstrap path
			}
		},
		'confirmed'
	);

	// 4. Subscribe to vault balances. Use the token program layout: we
	//    only need the `amount` field at offset 64 (u64 LE).
	const subscribeVault = (pk: PublicKey, apply: (amount: number) => void): number =>
		conn.onAccountChange(
			pk,
			(acc) => {
				try {
					if (acc.data.length < 72) return;
					const amount = Buffer.from(acc.data).readBigUInt64LE(64);
					apply(Number(amount));
				} catch (err) {
					console.error('Vault decode failed:', err);
				}
			},
			'confirmed'
		);
	const vaultSub = subscribeVault(vaultPDA, (n) => gameStore.setVaultBalance(n));
	const seedVaultSub = subscribeVault(seedVaultPDA, (n) => gameStore.setSeedVaultBalance(n));

	// 5. Program logs → live events → feed + history refresh hooks.
	const logsSub = conn.onLogs(
		PROGRAM_ID,
		(logs) => {
			if (logs.err) return;
			const events = decodeEventsFromLogs(logs.logs ?? []);
			if (events.length === 0) return;

			const blockTimeSec = Math.floor(Date.now() / 1000); // approximate until we fetch the tx
			for (const ev of events) {
				if (ev.kind === 'KeyPurchased') {
					feedStore.addEntry(eventToFeedEntry(ev, logs.signature, blockTimeSec));
				} else if (ev.kind === 'RoundWon') {
					// Record the settlement so RoundEndScreen can flip from
					// "processing" to "confirmed" in real time. Numeric
					// fields are clamped to Number: the pot is at most a
					// u64 but always fits in Number.MAX_SAFE_INTEGER for
					// any realistic round.
					settlementStore.record({
						round: Number(ev.round),
						winner: ev.winner.toBase58(),
						winnerPayout: Number(ev.winnerPayout),
						seedAmount: Number(ev.seedAmount),
						finalPot: Number(ev.finalPot),
						seedCut: Number(ev.seedCut),
						burnCut: Number(ev.burnCut),
						totalEntries: Number(ev.totalEntries),
						txSignature: logs.signature,
						observedAt: Date.now()
					});
					// Trigger a history refresh: the indexer + API will have
					// the settled row once the tx finalizes.
					setTimeout(() => historyStore.load().catch(() => {}), 5_000);
				}
			}
		},
		'confirmed'
	);

	return {
		teardown: async () => {
			try {
				await conn.removeAccountChangeListener(gameStateSub);
				await conn.removeAccountChangeListener(roundStatsSub);
				await conn.removeAccountChangeListener(vaultSub);
				await conn.removeAccountChangeListener(seedVaultSub);
				await conn.removeOnLogsListener(logsSub);
			} catch {
				// Swallow: subscriptions may already be gone during HMR.
			}
		}
	};
}
