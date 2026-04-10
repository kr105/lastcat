<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { clockStore, secondsLeft } from '$lib/stores/clock';
	import {
		potAmount,
		winnerAmount,
		lastBuyer,
		entryCount,
		isActive,
		round,
	} from '$lib/stores/game';
	import { publicKey } from '$lib/stores/wallet';
	import { SEED_FEE_BPS, BURN_FEE_BPS } from '$lib/solana/constants';
	import { PublicKey } from '@solana/web3.js';
	import Navbar from '../components/Navbar.svelte';
	import HeroTagline from '../components/HeroTagline.svelte';
	import ContractAddress from '../components/ContractAddress.svelte';
	import CountdownTimer from '../components/CountdownTimer.svelte';
	import TimerDecayBar from '../components/TimerDecayBar.svelte';
	import PrizePoolCard from '../components/PrizePoolCard.svelte';
	import WalletSafeNotice from '../components/WalletSafeNotice.svelte';
	import HowItWorks from '../components/HowItWorks.svelte';
	import LiveFeed from '../components/LiveFeed.svelte';
	import PastRounds from '../components/PastRounds.svelte';
	import Footer from '../components/Footer.svelte';
	import StickyCTA from '../components/StickyCTA.svelte';
	import Toast from '../components/Toast.svelte';
	import ConfettiRain from '../components/ConfettiRain.svelte';
	import RoundEndScreen from '../components/RoundEndScreen.svelte';
	import RoundOverBanner from '../components/RoundOverBanner.svelte';
	import ErrorBanner from '../components/ErrorBanner.svelte';
	import AudioUnlockPrompt from '../components/AudioUnlockPrompt.svelte';
	import DethroneAlert from '../components/DethroneAlert.svelte';

	let showRoundEnd = $state(false);
	let showConfetti = $state(false);

	// Frozen snapshot of the round outcome at the moment the timer expired,
	// so the end-screen keeps showing the right numbers even after we reset.
	let endSnapshot = $state({
		round: 0,
		winner: '',
		winnerPayout: 0,
		burnedAmount: 0,
		seedCut: 0,
		totalEntries: 0,
		userWon: false,
	});

	onMount(() => {
		clockStore.start();
	});

	// Per-round bookkeeping for the end-of-round modal. Two separate
	// counters so we can tell apart "watched the countdown for round N"
	// from "already showed + dismissed the end screen for round N".
	//
	// sawTickingDownForRound: the round number where we actually saw
	// $secondsLeft > 0 at least once in this session. Prevents showing
	// the celebration to someone who refreshes into an already-expired
	// round, and prevents a stale value from leaking across rounds.
	//
	// lastShownRound: the round number whose end screen we already
	// opened in this session. Without this, closing the modal would
	// immediately reopen it because $isActive stays true until the
	// cranker settles on-chain, and the effect reruns on every close.
	let sawTickingDownForRound = $state(0);
	let lastShownRound = $state(0);

	// Trigger round-end screen + confetti when the countdown hits zero.
	$effect(() => {
		if (!$isActive) return;
		const currentRound = $round;
		if (currentRound === 0) return;

		// Still ticking down. Mark this round as "watched" and bail.
		if ($secondsLeft > 0) {
			sawTickingDownForRound = currentRound;
			return;
		}

		// $secondsLeft === -1 is the "deadline=0, waiting for first entry"
		// sentinel for a fresh round. NOT an expired timer: bail.
		if ($secondsLeft !== 0) return;

		// Only celebrate a timer we actually watched tick down in this
		// same round. Prevents refresh-into-expired and cross-round leaks.
		if (sawTickingDownForRound !== currentRound) return;

		// Already shown (and presumably dismissed) for this exact round.
		// Guards against the effect reopening the modal on close, since
		// $isActive stays true until settle_round lands on-chain.
		if (lastShownRound === currentRound) return;

		if (showRoundEnd) return;

		const pot = $potAmount;
		const winnerPk = $lastBuyer;
		const userWon = !!(
			$publicKey &&
			winnerPk &&
			!winnerPk.equals(PublicKey.default) &&
			$publicKey.equals(winnerPk)
		);

		endSnapshot = {
			round: currentRound,
			winner: winnerPk && !winnerPk.equals(PublicKey.default) ? winnerPk.toBase58() : '',
			winnerPayout: $winnerAmount,
			burnedAmount: Math.floor((pot * BURN_FEE_BPS) / 10000),
			seedCut: Math.floor((pot * SEED_FEE_BPS) / 10000),
			totalEntries: $entryCount,
			userWon,
		};

		showRoundEnd = true;
		lastShownRound = currentRound;
		if (userWon) showConfetti = true;
	});

	onDestroy(() => {
		clockStore.stop();
	});
</script>

<div class="app">
	<ErrorBanner />
	<Navbar />
	<main>
		<HeroTagline />
		<ContractAddress />
		<CountdownTimer />
		<TimerDecayBar />
		<RoundOverBanner hidden={showRoundEnd} />
		<PrizePoolCard />
		<WalletSafeNotice />
		<HowItWorks />
		<LiveFeed />
		<PastRounds />
		<Footer />
	</main>
	<StickyCTA />
	<AudioUnlockPrompt />
	<DethroneAlert />
	<Toast />
	<ConfettiRain active={showConfetti} />
	<RoundEndScreen
		visible={showRoundEnd}
		round={endSnapshot.round}
		winner={endSnapshot.winner}
		winnerPayout={endSnapshot.winnerPayout}
		burnedAmount={endSnapshot.burnedAmount}
		seedCut={endSnapshot.seedCut}
		totalEntries={endSnapshot.totalEntries}
		userWon={endSnapshot.userWon}
		onNext={() => { showRoundEnd = false; showConfetti = false; }}
	/>
</div>

<style>
	.app {
		min-height: 100vh;
		max-width: 100vw;
		overflow-x: hidden;
	}

	main {
		padding-bottom: 20px;
	}
</style>
