<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { clockStore } from '$lib/stores/clock';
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

	let showRoundEnd = $state(false);
	let showConfetti = $state(false);

	onMount(() => {
		clockStore.start();
	});

	onDestroy(() => {
		clockStore.stop();
	});
</script>

<div class="app">
	<Navbar />
	<main>
		<HeroTagline />
		<ContractAddress />
		<CountdownTimer />
		<TimerDecayBar />
		<PrizePoolCard />
		<WalletSafeNotice />
		<HowItWorks />
		<LiveFeed />
		<StatsBar />
		<Footer />
	</main>
	<StickyCTA />
	<Toast />
	<ConfettiRain active={showConfetti} />
	<RoundEndScreen
		visible={showRoundEnd}
		winner="7EcD...LtV"
		winnerPayout={2205000000000}
		burnedAmount={122500000000}
		seedCut={122500000000}
		totalEntries={47}
		roundNumber={3}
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
