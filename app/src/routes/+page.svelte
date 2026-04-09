<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { clockStore, secondsLeft } from '$lib/stores/clock';
	import {
		gameStore,
		potAmount,
		winnerAmount,
		lastBuyer,
		entryCount,
		round,
		isActive,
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
	import StatsBar from '../components/StatsBar.svelte';
	import Footer from '../components/Footer.svelte';
	import StickyCTA from '../components/StickyCTA.svelte';
	import Toast from '../components/Toast.svelte';
	import ConfettiRain from '../components/ConfettiRain.svelte';
	import RoundEndScreen from '../components/RoundEndScreen.svelte';
	import RoundOverBanner from '../components/RoundOverBanner.svelte';
	import ErrorBanner from '../components/ErrorBanner.svelte';
	import AudioUnlockPrompt from '../components/AudioUnlockPrompt.svelte';
	import DevPanel from '../components/DevPanel.svelte';

	let showRoundEnd = $state(false);
	let showConfetti = $state(false);

	// Frozen snapshot of the round outcome at the moment the timer expired,
	// so the end-screen keeps showing the right numbers even after we reset.
	let endSnapshot = $state({
		winner: '',
		winnerPayout: 0,
		burnedAmount: 0,
		seedCut: 0,
		totalEntries: 0,
		roundNumber: 0,
		userWon: false,
	});

	onMount(() => {
		clockStore.start();
	});

	// DEMO: when the user connects a wallet, make them the current "last buyer"
	// in the mock data so they appear as the prospective winner.
	$effect(() => {
		if ($publicKey) {
			gameStore.setLastBuyer($publicKey);
		}
	});

	// Track whether we witnessed the countdown crossing from >0 to 0 in this
	// session. If a visitor refreshes after the round already ended, we don't
	// want to spam them with the celebration modal — the inline StickyCTA
	// "settle the round" state is the right UX for that case.
	let sawTickingDown = $state(false);

	// Trigger round-end screen + confetti when the countdown hits zero.
	$effect(() => {
		if (!$isActive) return;
		if ($secondsLeft > 0) {
			sawTickingDown = true;
			return;
		}
		if (!sawTickingDown) return; // round was already over when we loaded
		if (showRoundEnd) return; // already showing

		const pot = $potAmount;
		const winnerPk = $lastBuyer;
		const userWon = !!(
			$publicKey &&
			winnerPk &&
			!winnerPk.equals(PublicKey.default) &&
			$publicKey.equals(winnerPk)
		);

		endSnapshot = {
			winner: winnerPk && !winnerPk.equals(PublicKey.default) ? winnerPk.toBase58() : '',
			winnerPayout: $winnerAmount,
			burnedAmount: Math.floor((pot * BURN_FEE_BPS) / 10000),
			seedCut: Math.floor((pot * SEED_FEE_BPS) / 10000),
			totalEntries: $entryCount,
			roundNumber: $round,
			userWon,
		};

		showRoundEnd = true;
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
		<StatsBar />
		<Footer />
	</main>
	<StickyCTA />
	<DevPanel
		onResetModal={() => { showRoundEnd = false; showConfetti = false; }}
		onClearWitness={() => { sawTickingDown = false; }}
	/>
	<AudioUnlockPrompt />
	<Toast />
	<ConfettiRain active={showConfetti} />
	<RoundEndScreen
		visible={showRoundEnd}
		winner={endSnapshot.winner}
		winnerPayout={endSnapshot.winnerPayout}
		burnedAmount={endSnapshot.burnedAmount}
		seedCut={endSnapshot.seedCut}
		totalEntries={endSnapshot.totalEntries}
		roundNumber={endSnapshot.roundNumber}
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
