<script lang="ts">
	import { roundStatsStore } from '$lib/stores/roundStats';
	import { isActive, round, lastBuyer, deadline, potAmount } from '$lib/stores/game';
	import { clockStore } from '$lib/stores/clock';
	import { publicKey } from '$lib/stores/wallet';
	import { computeCrownBoard } from '$lib/crown/computeCrownBoard';
	import { truncateAddress, formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
	import PubkeyAvatar from '../PubkeyAvatar.svelte';

	const board = $derived(
		computeCrownBoard({
			roundStats: $roundStatsStore,
			isActive: $isActive,
			round: $round,
			lastBuyer: $lastBuyer,
			deadline: $deadline,
			potAmount: $potAmount,
			nowSec: $clockStore.now
		})
	);

	function fmtHeld(s: number): string {
		const m = Math.floor(s / 60);
		const sec = s % 60;
		return m > 0 ? `${m}m ${String(sec).padStart(2, '0')}s` : `${sec}s`;
	}

	function isYou(addr: string): boolean {
		return $publicKey?.toBase58() === addr;
	}
</script>

{#if board.visible}
	<div class="pillar">
		<div class="pillar-head">crown pool (20% of the pot)</div>
		{#each board.rows as row (row.player)}
			<div class="pillar-row" class:you={isYou(row.player)} class:king={row.isKing}>
				<span class="rk">{row.rank}</span>
				<span class="av"><PubkeyAvatar pubkey={row.player} size={20} /></span>
				<span class="addr">{row.isKing ? '👑 ' : ''}{truncateAddress(row.player)}</span>
				<span class="held">{fmtHeld(row.heldSeconds)}</span>
				<span class="share">
					{#if row.isKing}
						→ 60% if they win
					{:else}
						~{formatTokenAmountFull(row.projectedShare ?? 0, DECIMALS)} $CATCOIN
					{/if}
				</span>
			</div>
		{/each}
		{#if !board.hasChallengers}
			{#if board.rows.some((r) => r.isKing)}
				<div class="pillar-empty">no challengers yet</div>
			{:else}
				<div class="pillar-empty">waiting for the first cat</div>
			{/if}
		{/if}
	</div>
{/if}

<style>
	.pillar {
		display: flex;
		flex-direction: column;
		padding: 8px 0 24px;
	}
	.pillar-head {
		font-family: var(--font-display);
		font-style: italic;
		font-size: 11px;
		letter-spacing: 0.3px;
		color: var(--text-muted);
		text-align: right;
		padding: 11px 2px 6px;
		border-top: 1px solid rgba(217, 164, 65, 0.16);
	}
	.pillar-row {
		display: grid;
		grid-template-columns: 14px 20px 1fr auto;
		grid-template-areas: 'rk av addr held' 'rk av share share';
		column-gap: 6px;
		align-items: center;
		padding: 7px 2px;
		border-top: 1px solid rgba(217, 164, 65, 0.1);
	}
	.rk {
		grid-area: rk;
		font-family: var(--font-numeral);
		font-size: 11px;
		color: var(--text-muted);
	}
	.av {
		grid-area: av;
		display: flex;
		align-items: center;
	}
	.addr {
		grid-area: addr;
		font-family: var(--font-numeral);
		font-size: 12px;
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.held {
		grid-area: held;
		font-family: var(--font-numeral);
		font-variant-numeric: lining-nums tabular-nums;
		font-size: 12px;
		color: var(--text-muted);
		text-align: right;
	}
	.share {
		grid-area: share;
		font-family: var(--font-numeral);
		font-variant-numeric: lining-nums tabular-nums;
		font-size: 12px;
		color: var(--accent-gold);
		text-align: right;
		margin-top: 1px;
	}
	.pillar-row.king .share {
		color: var(--text-muted);
		font-style: italic;
	}
	.pillar-row.you {
		background: rgba(90, 200, 245, 0.08);
	}
	.pillar-empty {
		font-family: var(--font-display);
		font-style: italic;
		font-size: 11px;
		color: var(--text-muted);
		text-align: right;
		padding: 8px 2px;
	}
</style>
