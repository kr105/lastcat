<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { statsStore } from '$lib/stores/stats';
	import { formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';

	function fmtNum(n: number): string {
		return n.toLocaleString('en-US');
	}

	onMount(() => statsStore.start());
	onDestroy(() => statsStore.stop());
</script>

{#if $statsStore.stats}
	{@const s = $statsStore.stats}
	<section class="lifetime" aria-label="Lifetime stats">
		<div class="cell">
			<span class="num mono text-gold">{fmtNum(s.totalSettled)}</span>
			<span class="lbl">rounds settled</span>
		</div>
		<span class="sep" aria-hidden="true">·</span>
		<div class="cell">
			<span class="num mono text-gold">{fmtNum(s.totalEntries)}</span>
			<span class="lbl">entries</span>
		</div>
		<span class="sep" aria-hidden="true">·</span>
		<div class="cell">
			<span class="num mono text-gold">{fmtNum(s.uniquePlayers)}</span>
			<span class="lbl">cats playing</span>
		</div>
		<span class="sep" aria-hidden="true">·</span>
		<div class="cell">
			<span class="num mono text-gold">🔥 {formatTokenAmountFull(Number(s.totalBurned), DECIMALS)}</span>
			<span class="lbl">burned</span>
		</div>
	</section>
{/if}

<style>
	.lifetime {
		display: flex;
		justify-content: center;
		align-items: baseline;
		gap: 14px;
		margin: 16px auto 24px;
		padding: 10px 22px;
		max-width: 560px;
		background: rgba(20, 24, 36, 0.55);
		border: 1px solid rgba(250, 204, 21, 0.18);
		border-radius: 999px;
		font-size: 12px;
	}

	.cell {
		display: inline-flex;
		align-items: baseline;
		gap: 6px;
	}

	.num {
		font-size: 16px;
		font-weight: 800;
		letter-spacing: 0.3px;
	}

	.lbl {
		color: var(--text-muted);
		font-size: 11px;
		letter-spacing: 1.2px;
		text-transform: uppercase;
	}

	.sep {
		color: var(--text-muted);
		opacity: 0.4;
	}

	@media (max-width: 480px) {
		.lifetime {
			gap: 8px;
			padding: 8px 12px;
			font-size: 11px;
		}
		.num { font-size: 14px; }
		.lbl { font-size: 10px; }
	}
</style>
