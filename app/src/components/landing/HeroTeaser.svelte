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
	<div class="scene">
		<div class="halo"></div>
		<div class="flag">
			<div class="flag-label mono">{teaserLabel}</div>
			<div class="flag-value mono">{lastPayout > 0 ? formatTokenAmountFull(lastPayout, DECIMALS) : '...'}</div>
			<div class="flag-token mono">$CATCOIN</div>
		</div>
		<div class="pole" aria-hidden="true"></div>
		<div class="cat" aria-hidden="true">
			<div class="crown">👑</div>
			<div class="coin"></div>
		</div>
		<div class="hill" aria-hidden="true"></div>
	</div>

	<h1>Be the last one standing.<br/><span class="gold">Win the entire pot.</span></h1>
	<p class="sub">
		Pay 1,000 $CATCOIN to plant your flag. Each entry resets a shrinking timer.
		When it hits zero, the last cat wins 90% of the pot.
	</p>

	<button class="cta" onclick={playNow}>Play now &rarr;</button>
</section>

<style>
	.hero {
		text-align: center;
		padding: 48px 24px 32px;
		max-width: 600px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 18px;
	}
	.scene {
		position: relative;
		width: 280px;
		height: 320px;
		margin-bottom: 8px;
	}
	.halo {
		position: absolute;
		top: 50%; left: 50%;
		transform: translate(-50%, -50%);
		width: 280px; height: 280px;
		border-radius: 50%;
		background: radial-gradient(circle, rgba(250, 204, 21, 0.18), transparent 60%);
		pointer-events: none;
	}
	.flag {
		position: absolute;
		top: 12px; left: 50%;
		transform: translateX(-50%);
		width: 180px;
		padding: 14px 12px;
		background: var(--surface);
		border: 1px solid rgba(250, 204, 21, 0.5);
		border-radius: var(--radius);
		text-align: center;
		box-shadow: 0 0 24px rgba(250, 204, 21, 0.18);
	}
	.flag-label { font-size: 10px; letter-spacing: 1.5px; color: var(--text-muted); }
	.flag-value { font-size: 32px; font-weight: 800; color: var(--accent-gold); margin-top: 4px; }
	.flag-token { font-size: 10px; color: var(--text-secondary); margin-top: 2px; letter-spacing: 1px; }
	.pole {
		position: absolute;
		top: 130px; left: 50%;
		transform: translateX(-50%);
		width: 2px; height: 60px;
		background: linear-gradient(to bottom, rgba(250, 204, 21, 0.55), rgba(103, 232, 249, 0.35));
	}
	.cat {
		position: absolute;
		top: 195px; left: 50%;
		transform: translateX(-50%);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 4px;
	}
	.crown { font-size: 18px; filter: drop-shadow(0 0 8px rgba(250, 204, 21, 0.55)); }
	.coin {
		width: 64px; height: 64px;
		border-radius: 50%;
		background: radial-gradient(circle at 30% 30%, #fafafa, #c8c8d0 50%, #6b6b73 100%);
		border: 2px solid rgba(250, 204, 21, 0.6);
		box-shadow: 0 0 22px rgba(250, 204, 21, 0.25);
	}
	.hill {
		position: absolute;
		bottom: 0; left: 50%;
		transform: translateX(-50%);
		width: 0; height: 0;
		border-left: 130px solid transparent;
		border-right: 130px solid transparent;
		border-bottom: 80px solid rgba(103, 232, 249, 0.10);
		pointer-events: none;
	}

	h1 {
		font-size: 36px;
		font-weight: 800;
		line-height: 1.05;
		color: var(--text-primary);
	}
	.gold { color: var(--accent-gold); }
	.sub {
		color: var(--text-secondary);
		font-size: 16px;
		line-height: 1.5;
		max-width: 480px;
	}
	.cta {
		padding: 16px 32px;
		border-radius: var(--radius);
		background: linear-gradient(135deg, var(--accent-gold), #f59e0b);
		color: #000;
		font-size: 17px;
		font-weight: 700;
		min-width: 220px;
		transition: filter 0.2s, transform 0.2s;
	}
	.cta:hover { filter: brightness(1.1); transform: translateY(-1px); }

	@media (max-width: 640px) {
		.hero { padding: 32px 16px 24px; }
		h1 { font-size: 28px; }
		.sub { font-size: 14px; }
	}
</style>
