<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { clockStore, secondsLeft } from '$lib/stores/clock';
	import { isActive, seedAmount, round } from '$lib/stores/game';
	import { latestSettlement } from '$lib/stores/settlement';
	import { publicKey } from '$lib/stores/wallet';
	import { formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
	import { track } from '$lib/analytics/events';
	import ArenaTopStrip from '../../components/arena/ArenaTopStrip.svelte';
	import Flag from '../../components/arena/Flag.svelte';
	import CatThrone from '../../components/arena/CatThrone.svelte';
	import ChallengerQueue from '../../components/arena/ChallengerQueue.svelte';
	import ArenaTimer from '../../components/arena/ArenaTimer.svelte';
	import StickyCTA from '../../components/StickyCTA.svelte';
	import ConfettiRain from '../../components/ConfettiRain.svelte';
	import RoundEndScreen from '../../components/RoundEndScreen.svelte';
	import Toast from '../../components/Toast.svelte';
	import ErrorBanner from '../../components/ErrorBanner.svelte';
	import AudioUnlockPrompt from '../../components/AudioUnlockPrompt.svelte';
	import DethroneAlert from '../../components/DethroneAlert.svelte';
	import EndgameFlash from '../../components/EndgameFlash.svelte';
	import WalletProfile from '../../components/WalletProfile.svelte';
	import SideRailLeft from '../../components/arena/SideRailLeft.svelte';
	import SideRailRight from '../../components/arena/SideRailRight.svelte';

	onMount(() => {
		clockStore.start();
	});

	onDestroy(() => {
		clockStore.stop();
	});

	let showRoundEnd = $state(false);
	let showConfetti = $state(false);
	let endSnapshot = $state({
		round: 0, winner: '', winnerPayout: 0, finalPot: 0, seedCut: 0, burnCut: 0, totalEntries: 0, userWon: false,
	});

	let sawTickingDownForRound = $state(0);
	let lastShownRound = $state(0);

	$effect(() => {
		if ($isActive && $secondsLeft > 0 && $round > 0) {
			sawTickingDownForRound = $round;
		}
	});

	$effect(() => {
		const settlement = $latestSettlement;
		if (!settlement) return;
		if (settlement.round !== sawTickingDownForRound) return;
		if (lastShownRound === settlement.round) return;
		if (showRoundEnd) return;
		const pk = $publicKey;
		const userWon = !!(pk && pk.toBase58() === settlement.winner);
		endSnapshot = {
			round: settlement.round,
			winner: settlement.winner,
			winnerPayout: settlement.winnerPayout,
			finalPot: settlement.finalPot,
			seedCut: settlement.seedCut,
			burnCut: settlement.burnCut,
			totalEntries: settlement.totalEntries,
			userWon,
		};
		showRoundEnd = true;
		lastShownRound = settlement.round;
		if (userWon) showConfetti = true;
		track('round_end_screen_shown', { round: settlement.round, user_won: userWon });
	});

	// Same Save-Data / prefers-reduced-motion gate as the landing.
	// When either is on, we skip the bg pan, the embers, and the
	// rubble drift so the page stays calm and bandwidth-light. The
	// game HUD on top is unaffected.
	let useMotion = $state(true);
	$effect(() => {
		const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
		const saveData = conn?.saveData === true;
		const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		useMotion = !saveData && !reduce;
	});

	const embers = [
		{ x: 6, y: 12, drift: 24, rise: 58, size: 2.4, duration: 8.4, delay: -1.2, alpha: 0.4 },
		{ x: 13, y: 8, drift: -20, rise: 64, size: 1.8, duration: 10.2, delay: -6.8, alpha: 0.3 },
		{ x: 22, y: 18, drift: 32, rise: 52, size: 3.2, duration: 9.1, delay: -3.7, alpha: 0.5 },
		{ x: 30, y: 6, drift: -26, rise: 70, size: 2, duration: 11.4, delay: -8.1, alpha: 0.34 },
		{ x: 39, y: 14, drift: 14, rise: 55, size: 2.6, duration: 8.9, delay: -5.2, alpha: 0.44 },
		{ x: 48, y: 4, drift: -32, rise: 66, size: 1.7, duration: 12.1, delay: -9.5, alpha: 0.28 },
		{ x: 56, y: 16, drift: 26, rise: 60, size: 2.9, duration: 9.6, delay: -2.8, alpha: 0.48 },
		{ x: 65, y: 10, drift: -18, rise: 72, size: 2.1, duration: 10.8, delay: -7.4, alpha: 0.32 },
		{ x: 74, y: 20, drift: 34, rise: 56, size: 3.4, duration: 8.1, delay: -4.6, alpha: 0.54 },
		{ x: 83, y: 12, drift: -28, rise: 68, size: 1.9, duration: 11.2, delay: -10.3, alpha: 0.3 },
		{ x: 92, y: 18, drift: 20, rise: 62, size: 2.5, duration: 9.8, delay: -0.8, alpha: 0.42 }
	].map((ember) => ({
		...ember,
		midDrift: Math.round(ember.drift * 0.42),
		midRise: Math.round(ember.rise * 0.54)
	}));
</script>

<div class="arena">
	<!-- Cinematic backdrop. Same vocabulary as the landing teaser:
	     battlefield plate panning slowly, vignette, embers rising,
	     rubble silhouette as the foreground horizon. The game HUD
	     (top strip, scene column, rails, CTA) lives on top. -->
	<div class="backdrop" aria-hidden="true">
		<img class="bg-plate" src="/bg-plate.jpg" alt="" class:still={!useMotion} />
		<div class="vignette"></div>
		{#if useMotion}
			<div class="embers">
				{#each embers as ember}
					<span
						class="ember"
						style:--x="{ember.x}%"
						style:--y="{ember.y}%"
						style:--drift="{ember.drift}px"
						style:--rise="-{ember.rise}vh"
						style:--mid-drift="{ember.midDrift}px"
						style:--mid-rise="-{ember.midRise}vh"
						style:--size="{ember.size}px"
						style:--duration="{ember.duration}s"
						style:--delay="{ember.delay}s"
						style:--alpha={ember.alpha}
					></span>
				{/each}
			</div>
		{/if}
		<img class="rubble" src="/rubble.png" alt="" class:still={!useMotion} />
	</div>

	<ErrorBanner />

	<header class="arena-top">
		<ArenaTopStrip />
	</header>

	<div class="arena-stage">
		<aside class="arena-rail left"><SideRailLeft /></aside>

		<div class="arena-scene">
			<div class="flag-slot"><Flag winBurst={showConfetti} /></div>
			<div class="cat-slot"><CatThrone /></div>
			<div class="queue-slot">
				{#if $isActive}
					<ChallengerQueue />
				{:else}
					<div class="stay-tuned mono">
						<span class="dot"></span>
						{#if $seedAmount > 0}
							next round seeded with {formatTokenAmountFull($seedAmount, DECIMALS)} $CATCOIN, starting soon
						{:else}
							stay tuned, a new round will begin soon
						{/if}
					</div>
				{/if}
			</div>
			<div class="timer-slot"><ArenaTimer /></div>
		</div>

		<aside class="arena-rail right"><SideRailRight /></aside>
	</div>

	<footer class="arena-cta">
		<StickyCTA />
		<p class="chain-note">
			<span class="beta">BETA</span>
			all game logic runs on-chain via smart contract
		</p>
	</footer>
</div>

<ConfettiRain active={showConfetti} />
<RoundEndScreen
	visible={showRoundEnd}
	round={endSnapshot.round}
	winner={endSnapshot.winner}
	winnerPayout={endSnapshot.winnerPayout}
	finalPot={endSnapshot.finalPot}
	seedCut={endSnapshot.seedCut}
	burnCut={endSnapshot.burnCut}
	totalEntries={endSnapshot.totalEntries}
	userWon={endSnapshot.userWon}
	onNext={() => {
		track('round_end_screen_dismissed', { round: endSnapshot.round });
		showRoundEnd = false;
		showConfetti = false;
	}}
/>
<AudioUnlockPrompt />
<DethroneAlert />
<EndgameFlash />
<WalletProfile />
<Toast />

<style>
	.arena {
		min-height: 100vh;
		display: flex;
		flex-direction: column;
		background: var(--bg);
		position: relative;
		overflow: hidden;
		isolation: isolate;
	}

	/* Backdrop holds the cinematic layers. Each layer is absolute and
	   the parent fills the viewport via inset: 0. */
	.backdrop {
		position: absolute;
		inset: 0;
		pointer-events: none;
		z-index: 0;
	}

	.bg-plate {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: center;
		opacity: 0.85;
		transform-origin: 50% 52%;
		animation: bg-drift 36s cubic-bezier(0.45, 0, 0.2, 1) infinite;
		will-change: transform;
	}
	.bg-plate.still { animation: none; }

	.vignette {
		position: absolute;
		inset: 0;
		background:
			radial-gradient(ellipse at 50% 40%, rgba(0, 0, 0, 0) 18%, rgba(0, 0, 0, 0.45) 70%, rgba(5, 5, 8, 0.88) 100%),
			linear-gradient(to top, rgba(5, 5, 8, 0.6), transparent 32%),
			linear-gradient(to bottom, rgba(5, 5, 8, 0.55), transparent 24%);
	}

	.embers {
		position: absolute;
		inset: 0;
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
			0 0 5px rgba(255, 138, 0, 0.6),
			0 0 16px rgba(255, 92, 0, 0.32);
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
		max-height: 42%;
		object-fit: contain;
		object-position: bottom;
		z-index: 1;
		filter:
			drop-shadow(0 -6px 18px rgba(0, 0, 0, 0.6))
			contrast(1.05);
		animation: rubble-drift 36s cubic-bezier(0.45, 0, 0.2, 1) infinite;
		will-change: transform;
	}
	.rubble.still { animation: none; }

	/* HUD layers above the backdrop. */
	.arena-top {
		flex: 0 0 56px;
		display: flex;
		align-items: center;
		padding: 0 16px;
		position: relative;
		z-index: 5;
	}
	.arena-stage {
		flex: 1;
		display: flex;
		gap: 16px;
		padding: 0 16px;
		position: relative;
		z-index: 5;
	}
	.arena-scene {
		flex: 1;
		max-width: 480px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		justify-content: space-between;
		gap: 8px;
		padding: 16px 14px;
		position: relative;
		/* No card. A soft radial scrim keeps the hero legible over the
		   bright battlefield while letting the scene bleed to the edges,
		   so the King reads as standing ON the field, not in a widget. */
		background:
			radial-gradient(ellipse 78% 72% at 50% 44%,
				rgba(8, 6, 5, 0.86) 0%,
				rgba(8, 6, 5, 0.66) 52%,
				rgba(8, 6, 5, 0) 100%);
		border: none;
		box-shadow: none;
	}
	.arena-rail {
		flex: 0 0 200px;
		display: none;
	}
	.arena-cta {
		flex: 0 0 auto;
		padding: 12px 16px 20px;
		position: relative;
		z-index: 5;
	}
	.chain-note {
		margin-top: 9px;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		font-size: 11px;
		letter-spacing: 0.4px;
		color: var(--text-muted);
	}
	.chain-note .beta {
		font-family: var(--font-mono);
		font-size: 9px;
		font-weight: 700;
		letter-spacing: 1px;
		padding: 2px 6px;
		border-radius: 5px;
		color: var(--accent-gold);
		background: rgba(217, 164, 65, 0.12);
		border: 1px solid rgba(217, 164, 65, 0.35);
	}

	.flag-slot { flex: 0 0 140px; display: flex; align-items: stretch; position: relative; z-index: 1; }
	.cat-slot { flex: 0 0 140px; display: flex; align-items: center; justify-content: center; position: relative; z-index: 1; }
	.queue-slot { flex: 0 0 80px; display: flex; align-items: center; justify-content: center; position: relative; z-index: 1; }
	.timer-slot { flex: 0 0 100px; display: flex; align-items: center; justify-content: center; position: relative; z-index: 1; }

	@media (min-width: 700px) {
		.arena-rail { display: block; }
	}

	.stay-tuned {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 8px 14px;
		border-radius: 999px;
		background: rgba(15, 18, 30, 0.72);
		border: 1px dashed rgba(103, 232, 249, 0.4);
		color: var(--accent-cyan);
		font-size: 11px;
		letter-spacing: 1px;
		text-transform: uppercase;
		backdrop-filter: blur(4px);
	}
	.dot {
		width: 7px; height: 7px;
		border-radius: 50%;
		background: var(--accent-cyan);
		box-shadow: 0 0 10px currentColor;
		animation: pulse 1.4s ease-in-out infinite;
	}

	/* Keyframes. */
	@keyframes bg-drift {
		0%, 100% { transform: scale(1.08) translate3d(-1.2%, -0.4%, 0); }
		42%      { transform: scale(1.1) translate3d(1%, 0.5%, 0); }
		72%      { transform: scale(1.09) translate3d(0.25%, -0.25%, 0); }
	}
	@keyframes rubble-drift {
		0%, 100% { transform: scale(1.015) translate3d(0.4%, 0, 0); }
		42%      { transform: scale(1.025) translate3d(-0.8%, 0.2%, 0); }
		72%      { transform: scale(1.018) translate3d(-0.2%, 0, 0); }
	}
	@keyframes ember-rise {
		0%   { transform: translate3d(0, 0, 0) scale(0.75); opacity: 0; }
		12%  { opacity: var(--alpha); }
		55%  { transform: translate3d(var(--mid-drift), var(--mid-rise), 0) scale(1); opacity: var(--alpha); }
		100% { transform: translate3d(var(--drift), var(--rise), 0) scale(0.35); opacity: 0; }
	}

	@media (prefers-reduced-motion: reduce) {
		.bg-plate, .rubble, .ember { animation: none !important; }
	}
</style>
