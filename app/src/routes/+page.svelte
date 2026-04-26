<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { clockStore, secondsLeft } from '$lib/stores/clock';
	import { isActive, round } from '$lib/stores/game';
	import { latestSettlement } from '$lib/stores/settlement';
	import { publicKey } from '$lib/stores/wallet';
	import { track } from '$lib/analytics/events';
	import Navbar from '../components/Navbar.svelte';
	import HeroTagline from '../components/HeroTagline.svelte';
	import LifetimeStats from '../components/LifetimeStats.svelte';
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
	import EndgameFlash from '../components/EndgameFlash.svelte';
	import WalletProfile from '../components/WalletProfile.svelte';

	let showRoundEnd = $state(false);
	let showConfetti = $state(false);

	// Frozen snapshot of the round outcome at the moment the timer expired,
	// so the end-screen keeps showing the right numbers even after we reset.
	let endSnapshot = $state({
		round: 0,
		winner: '',
		winnerPayout: 0,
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
	// Session bookkeeping for the end-of-round modal.
	//
	// sawTickingDownForRound: the round number where we saw the clock
	// ticking down at least once in this session. Guards against
	// showing the celebration modal to someone who refreshed the page
	// into an already-settled round — they didn't play, the
	// RoundOverBanner above the fold is enough.
	//
	// lastShownRound: the round number whose end screen we already
	// opened + dismissed. Without this, the effect would re-open the
	// modal the instant the user closes it.
	let sawTickingDownForRound = $state(0);
	let lastShownRound = $state(0);

	// Track "the user watched this round tick down".
	$effect(() => {
		if ($isActive && $secondsLeft > 0 && $round > 0) {
			sawTickingDownForRound = $round;
		}
	});

	// Reveal the end screen when the canonical `RoundWon` event lands
	// over the WS log subscription for the round we've been watching.
	//
	// Using `latestSettlement` (decoded from the chain event log) as
	// the trigger — not a local 5s timer — guarantees every client
	// shows the exact same winner and payout. The previous design read
	// a snapshot of live stores at `t=local_zero + 5s`, which created
	// a race: different clients saw different WS orderings and thus
	// different "winners". `latestSettlement` is frozen data from the
	// chain log, identical for everyone.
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
			seedCut: settlement.seedAmount,
			totalEntries: settlement.totalEntries,
			userWon,
		};

		showRoundEnd = true;
		lastShownRound = settlement.round;
		if (userWon) showConfetti = true;
		track('round_end_screen_shown', {
			round: settlement.round,
			user_won: userWon,
		});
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
		<LifetimeStats />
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
	<EndgameFlash />
	<WalletProfile />
	<Toast />
	<ConfettiRain active={showConfetti} />
	<RoundEndScreen
		visible={showRoundEnd}
		round={endSnapshot.round}
		winner={endSnapshot.winner}
		winnerPayout={endSnapshot.winnerPayout}
		seedCut={endSnapshot.seedCut}
		totalEntries={endSnapshot.totalEntries}
		userWon={endSnapshot.userWon}
		onNext={() => {
			track('round_end_screen_dismissed', { round: endSnapshot.round });
			showRoundEnd = false;
			showConfetti = false;
		}}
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
