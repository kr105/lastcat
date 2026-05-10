<script lang="ts">
	import { historyStore } from '$lib/stores/history';
	import { formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
	import { goto } from '$app/navigation';
	import { track } from '$lib/analytics/events';

	// Show "last won" as the teaser pot. It's a representative number,
	// not a live one. The landing intentionally does not subscribe to
	// the on-chain pot.
	let lastPayout = $derived(
		$historyStore.rounds.length > 0 ? $historyStore.rounds[0].winnerPayout : 0
	);
	let teaserLabel = $derived(lastPayout > 0 ? 'LAST POT' : 'NEXT POT');

	function playNow() {
		track('landing_play_click');
		goto('/arena');
	}
</script>

<section class="hero">
	<img class="hero-img" src="/og.jpg" alt="Last Cat Standing. Be the last. Win the pot." />

	{#if lastPayout > 0}
		<div class="last-pot mono">LAST POT: <span class="text-gold">{formatTokenAmountFull(lastPayout, DECIMALS)}</span> $CATCOIN</div>
	{/if}

	<button class="cta" onclick={playNow}>Play now &rarr;</button>
</section>

<style>
	.hero {
		text-align: center;
		padding: 32px 24px 32px;
		max-width: 880px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 22px;
	}
	.hero-img {
		width: 100%;
		max-width: 880px;
		height: auto;
		border-radius: var(--radius);
		border: 1px solid var(--surface-border);
		box-shadow: 0 12px 40px rgba(0, 0, 0, 0.45), 0 0 60px rgba(250, 204, 21, 0.08);
	}
	.last-pot {
		font-size: 13px;
		color: var(--text-secondary);
		letter-spacing: 1.2px;
		text-transform: uppercase;
	}
	.last-pot .text-gold { color: var(--accent-gold); font-weight: 800; }
	.cta {
		padding: 16px 36px;
		border-radius: var(--radius);
		background: linear-gradient(135deg, var(--accent-gold), #f59e0b);
		color: #000;
		font-size: 18px;
		font-weight: 800;
		letter-spacing: 0.5px;
		min-width: 240px;
		transition: filter 0.2s, transform 0.2s;
		box-shadow: 0 6px 20px rgba(250, 204, 21, 0.25);
	}
	.cta:hover { filter: brightness(1.1); transform: translateY(-1px); }

	@media (max-width: 640px) {
		.hero { padding: 20px 12px 24px; gap: 18px; }
		.cta { font-size: 16px; padding: 14px 28px; }
	}
</style>
