import { PublicKey } from '@solana/web3.js';
import { Buffer } from 'buffer';
import type { DecodedRoundStats } from '$lib/solana/coder';
import { POOL_FEE_BPS } from '$lib/solana/constants';

export interface CrownRow {
	player: string; // base58 pubkey
	heldSeconds: number; // finalized + live (king)
	isKing: boolean; // projected winner (excluded from pool)
	projectedShare: number | null; // pool base units; null for the king
	rank: number; // 1-based
}

export interface CrownBoard {
	visible: boolean;
	rows: CrownRow[];
	hasChallengers: boolean;
}

export interface CrownInput {
	roundStats: DecodedRoundStats | null;
	isActive: boolean;
	round: number; // game.round
	lastBuyer: PublicKey | null; // game.lastBuyer (null or PublicKey.default => no king)
	deadline: number; // unix sec (0 => timer not started)
	potAmount: number; // base units (derived pot store)
	nowSec: number; // clockStore.now (unix sec, may be fractional)
}

const EMPTY: CrownBoard = { visible: false, rows: [], hasChallengers: false };

type Holder = { pk: PublicKey; held: bigint };

function byRank(a: Holder, b: Holder): number {
	if (a.held !== b.held) return a.held > b.held ? -1 : 1; // held DESC
	return Buffer.compare(a.pk.toBuffer(), b.pk.toBuffer()); // pubkey bytes ASC
}

export function computeCrownBoard(input: CrownInput): CrownBoard {
	const { roundStats, isActive, round, lastBuyer, deadline, potAmount, nowSec } = input;

	// Freshness gate: game_state and round_stats arrive as separate WS
	// notifications; only render when both agree on the round.
	if (!isActive || roundStats === null || Number(roundStats.round) !== round) {
		return EMPTY;
	}

	const king = lastBuyer && !lastBuyer.equals(PublicKey.default) ? lastBuyer : null;
	const kingKey = king ? king.toBase58() : null;

	// Finalized held from top[] (dethroned-holder segments; do not tick).
	const held = new Map<string, Holder>();
	for (const e of roundStats.top) {
		if (e.player.equals(PublicKey.default) || e.heldSeconds <= 0n) continue;
		const k = e.player.toBase58();
		const cur = held.get(k);
		if (cur) cur.held += e.heldSeconds;
		else held.set(k, { pk: e.player, held: e.heldSeconds });
	}

	// King row: only add the live segment when last_entry_ts > 0 (after
	// start_round it is 0; a game_state notification landing before the
	// matching round_stats would otherwise give now - 0). Capped at the
	// deadline so it freezes on expiry. When last_entry_ts is still 0 (the
	// fresh/racing state) show the king ONLY if they carry prior-reign
	// finalized held; otherwise suppress the row so the pillar renders
	// "waiting for the first cat" instead of a garbage 0s king.
	let kingHolder: Holder | null = null;
	if (king && kingKey) {
		const finalized = held.get(kingKey)?.held ?? 0n;
		if (roundStats.lastEntryTs > 0n) {
			const cap = deadline > 0 ? Math.min(nowSec, deadline) : nowSec;
			const seg = BigInt(Math.max(0, Math.floor(cap) - Number(roundStats.lastEntryTs)));
			kingHolder = { pk: king, held: finalized + seg };
		} else if (finalized > 0n) {
			kingHolder = { pk: king, held: finalized };
		}
	}

	// Eligible pool recipients: everyone except the king, held DESC / bytes ASC.
	const eligible = [...held.values()]
		.filter((e) => e.pk.toBase58() !== kingKey && e.held > 0n)
		.sort(byRank);
	const paid = eligible.slice(0, 5);

	// Projected pool split (u128-safe floor, matching the contract).
	const pool = (BigInt(Math.floor(potAmount)) * BigInt(POOL_FEE_BPS)) / 10000n;
	const denom = paid.reduce((s, e) => s + e.held, 0n);
	const shares = new Map<string, number>();
	for (const e of paid) {
		shares.set(e.pk.toBase58(), denom > 0n ? Number((pool * e.held) / denom) : 0);
	}

	// Display: king (if shown) + paid eligible, ordered by held DESC overall.
	const display: Holder[] = [];
	if (kingHolder) display.push(kingHolder);
	display.push(...paid);
	display.sort(byRank);

	const rows: CrownRow[] = display.map((e, i) => {
		const key = e.pk.toBase58();
		const isKing = key === kingKey;
		return {
			player: key,
			heldSeconds: Number(e.held),
			isKing,
			projectedShare: isKing ? null : (shares.get(key) ?? 0),
			rank: i + 1
		};
	});

	return { visible: true, rows, hasChallengers: paid.length > 0 };
}
