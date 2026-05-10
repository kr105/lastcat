<script lang="ts">
	import { isActive, entryCount, seedAmount } from '$lib/stores/game';
	import { uniquePlayerCount } from '$lib/stores/feed';
	import { formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
</script>

{#if $isActive}
<div class="rail">
	<div class="rail-card">
		<div class="rail-label mono">ENTRIES</div>
		<div class="rail-value mono">{$entryCount}</div>
	</div>
	<div class="rail-card">
		<div class="rail-label mono">UNIQUE</div>
		<div class="rail-value mono">{$uniquePlayerCount}</div>
	</div>
	<div class="rail-card">
		<div class="rail-label mono">SEED</div>
		<div class="rail-value mono">{formatTokenAmountFull($seedAmount, DECIMALS)}</div>
	</div>
</div>
{/if}

<style>
	.rail { display: flex; flex-direction: column; gap: 10px; padding: 16px 0; }
	.rail-card { background: var(--surface); border: 1px solid var(--surface-border); border-radius: var(--radius-sm); padding: 10px 12px; }
	.rail-label { font-size: 10px; font-weight: 700; letter-spacing: 1.5px; color: var(--text-muted); }
	.rail-value { font-size: 18px; font-weight: 800; color: var(--accent-cyan); margin-top: 2px; }
</style>
