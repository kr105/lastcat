<script lang="ts">
	import { isActive, entryCount, seedAmount, potAmount } from '$lib/stores/game';
	import { uniquePlayerCount } from '$lib/stores/feed';
	import { formatTokenAmountFull } from '$lib/utils/format';
	import {
		DECIMALS, ENTRY_FEE_RAW, WINNER_FEE_BPS, POOL_FEE_BPS, BURN_FEE_BPS,
	} from '$lib/solana/constants';
	import CrownPillar from './CrownPillar.svelte';

	// Lower bound for the next round's opening pot: the seed_vault balance
	// above the min_buy reserve that start_round keeps, plus the seed
	// remainder of the current pot (at least 10%).
	const SEED_MIN_BPS = 10000 - WINNER_FEE_BPS - POOL_FEE_BPS - BURN_FEE_BPS;
	let nextRoundMin = $derived(
		Math.max(0, $seedAmount - ENTRY_FEE_RAW) +
			Math.floor(($potAmount * SEED_MIN_BPS) / 10000)
	);
</script>

{#if $isActive}
<div class="rail">
	<div class="rail-row">
		<div class="rail-label">entries</div>
		<div class="rail-value">{$entryCount}</div>
	</div>
	<div class="rail-row">
		<div class="rail-label">unique cats</div>
		<div class="rail-value">{$uniquePlayerCount}</div>
	</div>
	<div class="rail-row">
		<div class="rail-label">next round (min)</div>
		<div class="rail-value">{formatTokenAmountFull(nextRoundMin, DECIMALS)}</div>
	</div>
</div>
<CrownPillar />
{/if}

<style>
	/* Inscriptions, not cards: hairline-ruled rows etched into the
	   field's right margin. Right-aligned so they read inward. */
	.rail { display: flex; flex-direction: column; padding: 24px 0; }
	.rail-row {
		padding: 11px 2px;
		text-align: right;
		border-top: 1px solid rgba(217, 164, 65, 0.16);
	}
	.rail-row:last-child { border-bottom: 1px solid rgba(217, 164, 65, 0.16); }
	.rail-label {
		font-family: var(--font-display);
		font-style: italic;
		font-size: 11px;
		letter-spacing: 0.3px;
		color: var(--text-muted);
	}
	.rail-value {
		font-family: var(--font-numeral);
		font-weight: 700;
		font-size: 24px;
		line-height: 1;
		margin-top: 1px;
		color: var(--accent-gold);
		font-variant-numeric: lining-nums tabular-nums;
	}
</style>
