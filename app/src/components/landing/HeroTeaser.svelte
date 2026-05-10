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

	// Skip the heavy video when the user has Save-Data on (cellular,
	// metered connection) or prefers reduced motion. Both cases fall
	// back to the static poster image. Mobile network browsers and
	// accessibility users get a leaner, calmer page.
	let useMotion = $state(true);
	$effect(() => {
		const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
		const saveData = conn?.saveData === true;
		const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		useMotion = !saveData && !reduce;
	});

	const embers = [
		{ x: 8, y: 18, drift: 22, rise: 61, size: 2.4, duration: 8.4, delay: -1.2, alpha: 0.42 },
		{ x: 15, y: 12, drift: -18, rise: 54, size: 1.8, duration: 10.2, delay: -6.8, alpha: 0.32 },
		{ x: 23, y: 20, drift: 34, rise: 68, size: 3.2, duration: 9.1, delay: -3.7, alpha: 0.52 },
		{ x: 31, y: 9, drift: -24, rise: 49, size: 2, duration: 11.4, delay: -8.1, alpha: 0.36 },
		{ x: 39, y: 16, drift: 14, rise: 58, size: 2.6, duration: 8.9, delay: -5.2, alpha: 0.46 },
		{ x: 47, y: 7, drift: -30, rise: 63, size: 1.7, duration: 12.1, delay: -9.5, alpha: 0.3 },
		{ x: 55, y: 18, drift: 28, rise: 55, size: 2.9, duration: 9.6, delay: -2.8, alpha: 0.5 },
		{ x: 63, y: 11, drift: -16, rise: 70, size: 2.1, duration: 10.8, delay: -7.4, alpha: 0.34 },
		{ x: 71, y: 22, drift: 36, rise: 52, size: 3.4, duration: 8.1, delay: -4.6, alpha: 0.56 },
		{ x: 79, y: 14, drift: -26, rise: 66, size: 1.9, duration: 11.2, delay: -10.3, alpha: 0.31 },
		{ x: 87, y: 19, drift: 20, rise: 59, size: 2.5, duration: 9.8, delay: -0.8, alpha: 0.44 }
	].map((ember) => ({
		...ember,
		midDrift: Math.round(ember.drift * 0.42),
		midRise: Math.round(ember.rise * 0.54)
	}));

</script>

<section class="hero">
	<div class="stage">
		<img class="bg-plate" src="/bg-plate.jpg" alt="" aria-hidden="true" />

		<div class="embers" aria-hidden="true">
			{#each embers as ember}
				<span
					class="ember"
					style:--x="{ember.x}%"
					style:--y="{ember.y}%"
					style:--drift="{ember.drift}px"
					style:--rise="-{ember.rise}cqw"
					style:--mid-drift="{ember.midDrift}px"
					style:--mid-rise="-{ember.midRise}cqw"
					style:--size="{ember.size}px"
					style:--duration="{ember.duration}s"
					style:--delay="{ember.delay}s"
					style:--alpha={ember.alpha}
				></span>
			{/each}
		</div>

		<div class="vignette" aria-hidden="true"></div>

		<img class="rubble" src="/rubble.png" alt="" aria-hidden="true" />

		<div class="champion-rig">
			{#if useMotion}
				<video
					class="champion"
					autoplay
					muted
					loop
					playsinline
					preload="metadata"
					poster="/hero-cat-flag.webp"
					aria-hidden="true"
				>
					<source media="(max-width: 768px)" src="/hero-cat-flag-mobile.webm" type="video/webm" />
					<source src="/hero-cat-flag.webm" type="video/webm" />
					<img class="champion-fallback" src="/hero-cat-flag.png" alt="" />
				</video>
			{:else}
				<img class="champion" src="/hero-cat-flag.webp" alt="" aria-hidden="true" />
			{/if}
		</div>

		<div class="title-overlay" aria-hidden="true">
			<div class="last-cat mono">LAST CAT STANDING</div>
		</div>
	</div>

		<div class="copy">
			<h1>Be the last one standing.<br /><span class="gold">Win the entire pot.</span></h1>
			<p class="sub">
				Pay 1,000 $CATCOIN to plant your flag.<br class="mobile-break" />
				Each entry resets a shrinking timer.<br />
				When it hits zero, the last cat<br class="mobile-break" />
				wins 90% of the pot.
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
		width: 100%;
		max-width: min(1100px, 100vw);
		box-sizing: border-box;
		margin: 0 auto;
		padding: 24px 16px 32px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 28px;
	}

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
		container-type: inline-size;
		transform: translateZ(0);
	}

	.stage::before,
	.stage::after {
		content: '';
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.stage::before {
		z-index: 2;
		background:
			linear-gradient(100deg, rgba(5, 7, 16, 0.22), transparent 34%, rgba(250, 204, 21, 0.08) 64%, transparent 82%),
			radial-gradient(ellipse at 62% 38%, rgba(250, 204, 21, 0.16), transparent 34%);
		mix-blend-mode: screen;
		opacity: 0.42;
		animation: light-sweep 18s ease-in-out infinite;
	}

	.stage::after {
		z-index: 10;
		background:
			linear-gradient(to bottom, rgba(0, 0, 0, 0.1), transparent 44%, rgba(0, 0, 0, 0.26)),
			radial-gradient(ellipse at 50% 58%, transparent 34%, rgba(0, 0, 0, 0.42) 76%, rgba(0, 0, 0, 0.78) 100%);
		opacity: 0.88;
	}

	.bg-plate {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		z-index: 1;
		transform-origin: 50% 52%;
		animation: camera-drift 32s cubic-bezier(0.45, 0, 0.2, 1) infinite;
		will-change: transform;
	}

	.vignette {
		position: absolute;
		inset: 0;
		background:
			radial-gradient(ellipse at 52% 62%, rgba(250, 204, 21, 0.1), transparent 22%),
			linear-gradient(to top, rgba(5, 5, 8, 0.58), transparent 42%),
			radial-gradient(ellipse at 50% 64%, transparent 30%, rgba(0, 0, 0, 0.28) 72%, rgba(0, 0, 0, 0.68) 100%);
		pointer-events: none;
		z-index: 5;
		opacity: 0.9;
	}

	.embers {
		position: absolute;
		inset: 0;
		pointer-events: none;
		z-index: 4;
	}
	.ember {
		position: absolute;
		bottom: var(--y);
		left: var(--x);
		width: var(--size);
		height: var(--size);
		border-radius: 50%;
		background: rgba(255, 181, 71, var(--alpha));
		box-shadow:
			0 0 5px rgba(255, 138, 0, 0.68),
			0 0 16px rgba(255, 92, 0, 0.36);
		opacity: 0;
		animation: ember-rise var(--duration) cubic-bezier(0.18, 0.55, 0.25, 1) infinite;
		animation-delay: var(--delay);
		filter: blur(0.2px);
		will-change: transform, opacity;
	}

	.rubble {
		position: absolute;
		left: -2%;
		bottom: -2%;
		width: 104%;
		height: auto;
		z-index: 6;
		filter:
			drop-shadow(0 -4px 12px rgba(0, 0, 0, 0.56))
			contrast(1.04);
		transform-origin: 50% 100%;
		animation: foreground-drift 32s cubic-bezier(0.45, 0, 0.2, 1) infinite;
		will-change: transform;
	}

	.champion-rig {
		position: absolute;
		bottom: -3%;
		left: 33%;
		width: 30%;
		z-index: 7;
		transform-origin: 48% 94%;
		animation: hero-stance 7.8s ease-in-out infinite;
		will-change: transform;
	}

	.champion,
	.champion-fallback {
		display: block;
		width: 100%;
		height: auto;
	}

	.champion {
		filter:
			drop-shadow(0 10px 18px rgba(0, 0, 0, 0.58))
			contrast(1.03)
			saturate(0.98);
	}

	/* Subtle "LAST CAT STANDING" stamp on the stage, bottom-left, mono. */
	.title-overlay {
		position: absolute;
		bottom: 8%;
		left: 5%;
		z-index: 12;
		pointer-events: none;
	}
	.last-cat {
		font-size: clamp(13px, 1.6vw, 22px);
		font-weight: 800;
		letter-spacing: 0.16em;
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
		width: 100%;
		max-width: 560px;
		box-sizing: border-box;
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
	.mobile-break { display: none; }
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

	@keyframes camera-drift {
		0%, 100% { transform: scale(1.075) translate3d(-1.2%, -0.4%, 0); }
		42% { transform: scale(1.095) translate3d(1%, 0.5%, 0); }
		72% { transform: scale(1.085) translate3d(0.25%, -0.25%, 0); }
	}

	@keyframes foreground-drift {
		0%, 100% { transform: scale(1.015) translate3d(0.4%, 0, 0); }
		42% { transform: scale(1.025) translate3d(-0.8%, 0.2%, 0); }
		72% { transform: scale(1.018) translate3d(-0.2%, 0, 0); }
	}

	@keyframes light-sweep {
		0%, 100% { opacity: 0.32; transform: translate3d(-1.8%, 0, 0); }
		45% { opacity: 0.5; transform: translate3d(1.4%, -0.7%, 0); }
		70% { opacity: 0.38; transform: translate3d(0.4%, 0.4%, 0); }
	}

	@keyframes hero-stance {
		0%, 100% { transform: translate3d(0, 0, 0) rotate(-0.25deg); }
		45% { transform: translate3d(0.4%, -0.35%, 0) rotate(0.3deg); }
		70% { transform: translate3d(-0.18%, 0.12%, 0) rotate(0.08deg); }
	}

	@keyframes ember-rise {
		0% { transform: translate3d(0, 0, 0) scale(0.75); opacity: 0; }
		12% { opacity: var(--alpha); }
		55% { transform: translate3d(var(--mid-drift), var(--mid-rise), 0) scale(1); opacity: var(--alpha); }
		100% { transform: translate3d(var(--drift), var(--rise), 0) scale(0.35); opacity: 0; }
	}

	@media (prefers-reduced-motion: reduce) {
		.stage::before,
		.bg-plate,
		.rubble,
		.champion-rig,
		.ember {
			animation: none !important;
		}
	}

	@media (max-width: 640px) {
		.hero { padding: 16px 8px 24px; gap: 22px; }
		.stage { aspect-ratio: 16 / 9; }
		.champion-rig {
			left: 34%;
			bottom: -4%;
			width: 34%;
		}
		.copy { padding: 0 20px; }
		h1 { font-size: 24px; }
		.sub {
			width: 320px;
			max-width: 100%;
			font-size: 14px;
		}
		.mobile-break { display: initial; }
		.cta { font-size: 16px; padding: 14px 28px; min-width: 200px; }
		.last-cat { letter-spacing: 0.12em; }
	}
</style>
