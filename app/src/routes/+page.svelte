<script lang="ts">
	import { onMount } from 'svelte';
	import { historyStore } from '$lib/stores/history';
	import { formatTokenAmountFull, truncateAddress, solscanAddress } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
	import HeroTeaser from '../components/landing/HeroTeaser.svelte';
	import ContractAddress from '../components/ContractAddress.svelte';
	import Footer from '../components/Footer.svelte';
	import Navbar from '../components/Navbar.svelte';

	// The landing does not boot the live data layer, so it fetches round
	// history (REST) itself for the teaser and the winners list.
	let loaded = $state(false);
	onMount(() => {
		void historyStore.load().finally(() => (loaded = true));
	});

	let recent3 = $derived($historyStore.rounds.slice(0, 3));
</script>

<div class="page">
	<Navbar />
	<main>
		<HeroTeaser />

		<section class="how">
			<h2 class="how-title">How it works</h2>
			<ol class="how-steps">
				<li><span class="how-num">1</span><span>Pay 1,000 $CATCOIN to plant your flag.</span></li>
				<li><span class="how-num">2</span><span>Each entry resets a shrinking timer (3 min down to 5 sec).</span></li>
				<li><span class="how-num">3</span><span>Last cat when the timer hits zero wins 60% of the pot.</span></li>
			</ol>
		</section>

		<section class="winners">
			<h2 class="winners-title">Last winners</h2>
			{#if recent3.length === 0}
				<div class="winners-empty">
					{#if $historyStore.error}
						Couldn't load recent rounds. Try again in a moment.
					{:else if !loaded || $historyStore.loading}
						Loading recent rounds...
					{:else}
						No rounds finished yet.
					{/if}
				</div>
			{:else}
				<ul class="winners-list">
					{#each recent3 as r}
						<li class="winner-row">
							<div class="w-left">
								<a class="w-round mono" href="/round/{r.round}">R#{r.round}</a>
								<a class="w-addr mono" href={solscanAddress(r.winner)} target="_blank" rel="noopener noreferrer">
									{truncateAddress(r.winner)}
								</a>
							</div>
							<span class="w-payout mono">{formatTokenAmountFull(r.winnerPayout, DECIMALS)} $CATCOIN</span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		<section class="contract">
			<ContractAddress />
		</section>

		<Footer />
	</main>
</div>

<style>
	.page {
		min-height: 100vh;
		max-width: 100vw;
		overflow-x: hidden;
		background:
			radial-gradient(ellipse at 50% 20%, rgba(250, 204, 21, 0.06), transparent 60%),
			radial-gradient(ellipse at 80% 80%, rgba(103, 232, 249, 0.04), transparent 60%),
			var(--bg);
	}
	main { padding-bottom: 40px; }

	.how {
		width: 100%;
		max-width: 560px;
		margin: 16px auto 32px;
		padding: 0 24px;
		box-sizing: border-box;
	}
	.how-title {
		font-size: 22px;
		font-weight: 700;
		text-align: center;
		margin-bottom: 16px;
	}
	.how-steps {
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 0;
	}
	.how-steps li {
		display: flex;
		gap: 14px;
		align-items: center;
		padding: 14px 16px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
	}
	.how-num {
		width: 28px; height: 28px;
		flex-shrink: 0;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border-radius: 50%;
		background: var(--accent-gold);
		color: #000;
		font-weight: 800;
		font-size: 14px;
	}

	.winners {
		width: 100%;
		max-width: 560px;
		margin: 0 auto 32px;
		padding: 0 24px;
		box-sizing: border-box;
	}
	.winners-title {
		font-size: 22px;
		font-weight: 700;
		text-align: center;
		margin-bottom: 16px;
	}
	.winners-empty {
		text-align: center;
		color: var(--text-muted);
		font-size: 13px;
		padding: 16px;
	}
	.winners-list {
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 0;
	}
	.winner-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 12px 14px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
	}
	.w-left { display: flex; gap: 12px; align-items: center; }
	.w-round { color: var(--accent-gold); font-weight: 700; }
	.w-addr { color: var(--text-secondary); text-decoration: none; }
	.w-addr:hover { color: var(--text-primary); text-decoration: underline; }
	.w-payout { color: var(--accent-gold); font-weight: 700; }

	.contract {
		width: 100%;
		max-width: 560px;
		margin: 0 auto 24px;
		padding: 0 24px;
		box-sizing: border-box;
		text-align: center;
	}
</style>
