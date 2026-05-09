<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { clockStore } from '$lib/stores/clock';
	import { isActive, seedAmount } from '$lib/stores/game';
	import { formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
	import ArenaTopStrip from '../../components/arena/ArenaTopStrip.svelte';
	import Flag from '../../components/arena/Flag.svelte';
	import CatThrone from '../../components/arena/CatThrone.svelte';
	import Hill from '../../components/arena/Hill.svelte';
	import ChallengerQueue from '../../components/arena/ChallengerQueue.svelte';
	import ArenaTimer from '../../components/arena/ArenaTimer.svelte';
	import StickyCTA from '../../components/StickyCTA.svelte';

	onMount(() => {
		clockStore.start();
	});

	onDestroy(() => {
		clockStore.stop();
	});
</script>

<div class="arena">
	<header class="arena-top">
		<ArenaTopStrip />
	</header>

	<div class="arena-stage">
		<aside class="arena-rail left"><span>left rail (desktop)</span></aside>

		<div class="arena-scene">
			<Hill />
			<div class="flag-slot"><Flag /></div>
			<div class="pole-slot" aria-hidden="true">
				<span class="pole"></span>
			</div>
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

		<aside class="arena-rail right"><span>right rail (desktop)</span></aside>
	</div>

	<footer class="arena-cta"><StickyCTA /></footer>
</div>

<style>
	.arena {
		min-height: 100vh;
		display: flex;
		flex-direction: column;
		background:
			radial-gradient(ellipse at 50% 20%, rgba(250, 204, 21, 0.06), transparent 60%),
			radial-gradient(ellipse at 80% 80%, rgba(103, 232, 249, 0.04), transparent 60%),
			var(--bg);
		position: relative;
	}
	.arena::before {
		content: '';
		position: absolute;
		inset: 0;
		background-image: radial-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px);
		background-size: 32px 32px;
		pointer-events: none;
		z-index: 0;
	}

	.arena-top {
		flex: 0 0 56px;
		display: flex;
		align-items: center;
		padding: 0 16px;
		position: relative;
		z-index: 1;
	}

	.arena-stage {
		flex: 1;
		display: flex;
		gap: 16px;
		padding: 0 16px;
		position: relative;
		z-index: 1;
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
		padding: 8px 0;
		position: relative;
		overflow: hidden;
	}

	.arena-rail {
		flex: 0 0 200px;
		display: none;
	}

	.arena-cta {
		flex: 0 0 auto;
		padding: 12px 16px 20px;
		position: relative;
		z-index: 1;
	}

	.flag-slot { flex: 0 0 140px; display: flex; align-items: stretch; position: relative; z-index: 1; }
	.pole-slot {
		flex: 0 0 50px;
		display: flex;
		justify-content: center;
		align-items: center;
		position: relative;
		z-index: 1;
	}
	.pole {
		display: block;
		width: 2px;
		height: 100%;
		background: linear-gradient(to bottom, rgba(250, 204, 21, 0.55), rgba(103, 232, 249, 0.35));
	}
	.cat-slot { flex: 0 0 120px; display: flex; align-items: center; justify-content: center; position: relative; z-index: 1; }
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
		background: rgba(103, 232, 249, 0.06);
		border: 1px dashed rgba(103, 232, 249, 0.3);
		color: var(--accent-cyan);
		font-size: 11px;
		letter-spacing: 1px;
		text-transform: uppercase;
	}
	.dot {
		width: 7px; height: 7px;
		border-radius: 50%;
		background: var(--accent-cyan);
		box-shadow: 0 0 10px currentColor;
		animation: pulse 1.4s ease-in-out infinite;
	}
</style>
