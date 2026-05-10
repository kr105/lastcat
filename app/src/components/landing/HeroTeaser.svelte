<script lang="ts">
	import { historyStore } from '$lib/stores/history';
	import { formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
	import { goto } from '$app/navigation';
	import { track } from '$lib/analytics/events';

	// Last winner's payout shown as a representative pot. The landing
	// intentionally does not subscribe to the on-chain live pot.
	let lastPayout = $derived(
		$historyStore.rounds.length > 0 ? $historyStore.rounds[0].winnerPayout : 0
	);

	function playNow() {
		track('landing_play_click');
		goto('/arena');
	}

	// 14 ember particles. Each gets a unique index used to offset
	// horizontal position, animation delay, and travel distance via
	// CSS custom properties.
	const embers = Array.from({ length: 14 });
</script>

<section class="hero">
	<div class="stage">
		<img class="bg-plate" src="/bg-plate.jpg" alt="" aria-hidden="true" />

		<div class="embers" aria-hidden="true">
			{#each embers as _, i}
				<span class="ember" style="--i: {i};"></span>
			{/each}
		</div>

		<div class="vignette" aria-hidden="true"></div>

		<img class="rubble" src="/rubble.png" alt="" aria-hidden="true" />

		<div class="cat-rig">
			<img class="cat" src="/cat.png" alt="" aria-hidden="true" />
			<div class="flag-wrap">
				<img class="flag-cloth" src="/flag-cloth.png" alt="" aria-hidden="true" />
				<img class="flag-logo" src="/catlogo.jpg" alt="Catcoin emblem" />
			</div>
		</div>

		<div class="title-overlay" aria-hidden="true">
			<div class="last-cat mono">LAST CAT STANDING</div>
		</div>
	</div>

	<div class="copy">
		<h1>Be the last one standing.<br /><span class="gold">Win the entire pot.</span></h1>
		<p class="sub">
			Pay 1,000 $CATCOIN to plant your flag. Each entry resets a shrinking timer.
			When it hits zero, the last cat wins 90% of the pot.
		</p>

		{#if lastPayout > 0}
			<div class="last-pot mono">
				LAST POT: <span class="text-gold">{formatTokenAmountFull(lastPayout, DECIMALS)}</span> $CATCOIN
			</div>
		{/if}

		<button class="cta" onclick={playNow}>Play now &rarr;</button>
	</div>
</section>

<style>
	.hero {
		max-width: 1100px;
		margin: 0 auto;
		padding: 24px 16px 32px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 28px;
	}

	/* The stage is the cinematic scene. 2:1 aspect ratio matches
	   bg-plate.jpg and gives a wide hero on desktop, compact on mobile. */
	.stage {
		position: relative;
		width: 100%;
		aspect-ratio: 2 / 1;
		overflow: hidden;
		border-radius: var(--radius);
		border: 1px solid var(--surface-border);
		box-shadow:
			0 14px 50px rgba(0, 0, 0, 0.5),
			0 0 80px rgba(250, 204, 21, 0.08);
		background: #0a0b12;
		isolation: isolate;
	}

	.bg-plate {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		z-index: 1;
		animation: bg-pan 28s ease-in-out infinite;
	}

	.vignette {
		position: absolute;
		inset: 0;
		background:
			radial-gradient(ellipse at 50% 65%, transparent 28%, rgba(0,0,0,0.35) 70%, rgba(0,0,0,0.75) 100%);
		pointer-events: none;
		z-index: 5;
		animation: vignette-breath 9s ease-in-out infinite;
	}

	.embers {
		position: absolute;
		inset: 0;
		pointer-events: none;
		z-index: 4;
	}
	.ember {
		position: absolute;
		bottom: 14%;
		left: calc(6% + (var(--i) * 6.6%));
		width: 3px;
		height: 3px;
		border-radius: 50%;
		background: #ffb547;
		box-shadow:
			0 0 4px #ff8a00,
			0 0 10px rgba(255, 92, 0, 0.7);
		opacity: 0;
		animation: ember-rise 7.5s ease-out infinite;
		animation-delay: calc(var(--i) * -0.55s);
	}

	.rubble {
		position: absolute;
		left: -2%;
		bottom: -1%;
		width: 104%;
		height: auto;
		z-index: 6;
		filter: drop-shadow(0 -4px 12px rgba(0, 0, 0, 0.6));
	}

	/* The cat-rig holds the cat png + the flag attached at the top
	   of its pole. Positioned to stand on the rubble peak. */
	.cat-rig {
		position: absolute;
		bottom: 6%;
		left: 32%;
		width: 22%;
		z-index: 7;
	}

	.cat {
		position: relative;
		width: 100%;
		height: auto;
		display: block;
		transform-origin: 50% 100%;
		animation: cat-breath 4.4s ease-in-out infinite;
	}

	/* The flag floats above the cat's head, attached at its left edge
	   to the pole. The whole wrap rotates from that hinge under the
	   wind. */
	.flag-wrap {
		position: absolute;
		left: 36%;
		top: -28%;
		width: 95%;
		z-index: 8;
		transform-origin: left center;
		animation: flutter 3.6s ease-in-out infinite;
		filter: drop-shadow(0 4px 8px rgba(0, 0, 0, 0.45));
	}

	.flag-cloth {
		width: 100%;
		height: auto;
		display: block;
	}

	/* Catcoin emblem composed onto the flag. JPG with a circular coin,
	   clipped to a circle so the JPG corners disappear. */
	.flag-logo {
		position: absolute;
		top: 22%;
		left: 8%;
		width: 30%;
		height: auto;
		border-radius: 50%;
		box-shadow:
			0 0 0 2px rgba(0, 0, 0, 0.4),
			0 2px 6px rgba(0, 0, 0, 0.4);
	}

	/* Subtle "LAST CAT STANDING" stamp on the stage, bottom-left, mono. */
	.title-overlay {
		position: absolute;
		bottom: 8%;
		left: 5%;
		z-index: 9;
		pointer-events: none;
	}
	.last-cat {
		font-size: clamp(13px, 1.6vw, 22px);
		font-weight: 800;
		letter-spacing: 3px;
		color: rgba(255, 255, 255, 0.92);
		text-shadow:
			0 2px 8px rgba(0, 0, 0, 0.8),
			0 0 24px rgba(250, 204, 21, 0.15);
	}

	/* Copy block under the stage. */
	.copy {
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 16px;
		max-width: 560px;
		padding: 0 12px;
	}
	h1 {
		font-size: 36px;
		font-weight: 800;
		line-height: 1.06;
		color: var(--text-primary);
	}
	.gold { color: var(--accent-gold); }
	.sub {
		color: var(--text-secondary);
		font-size: 16px;
		line-height: 1.55;
	}
	.last-pot {
		font-size: 12px;
		color: var(--text-secondary);
		letter-spacing: 1.4px;
		text-transform: uppercase;
	}
	.last-pot .text-gold {
		color: var(--accent-gold);
		font-weight: 800;
	}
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
		box-shadow: 0 8px 22px rgba(250, 204, 21, 0.3);
	}
	.cta:hover { filter: brightness(1.1); transform: translateY(-1px); }

	/* Keyframes. Short, additive, looped. */
	@keyframes bg-pan {
		0%, 100% { transform: scale(1.06) translateX(-1.5%); }
		50%      { transform: scale(1.06) translateX(1.5%); }
	}
	@keyframes vignette-breath {
		0%, 100% { opacity: 0.55; }
		50%      { opacity: 0.85; }
	}
	@keyframes cat-breath {
		0%, 100% { transform: scaleY(1) scaleX(1); }
		50%      { transform: scaleY(1.012) scaleX(0.998); }
	}
	@keyframes flutter {
		0%   { transform: rotateY(0deg) skewY(-1deg) scaleX(1); }
		20%  { transform: rotateY(16deg) skewY(2deg) scaleX(0.97); }
		45%  { transform: rotateY(6deg) skewY(-1deg) scaleX(1); }
		70%  { transform: rotateY(22deg) skewY(3deg) scaleX(0.96); }
		100% { transform: rotateY(0deg) skewY(-1deg) scaleX(1); }
	}
	@keyframes ember-rise {
		0%   { transform: translate3d(0, 0, 0); opacity: 0; }
		8%   { opacity: 1; }
		85%  { opacity: 0.7; }
		100% { transform: translate3d(18px, -340px, 0); opacity: 0; }
	}

	/* Respect users with motion sensitivity. The composed scene stays;
	   nothing moves. */
	@media (prefers-reduced-motion: reduce) {
		.bg-plate, .vignette, .cat, .flag-wrap, .ember {
			animation: none !important;
		}
	}

	@media (max-width: 640px) {
		.hero { padding: 16px 8px 24px; gap: 22px; }
		h1 { font-size: 28px; }
		.sub { font-size: 14px; }
		.cta { font-size: 16px; padding: 14px 28px; min-width: 200px; }
		.last-cat { letter-spacing: 2px; }
	}
</style>
