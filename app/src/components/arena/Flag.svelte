<script lang="ts">
	import {
		potAmount, isActive, deadline, seedAmount, round, hasGameState,
	} from '$lib/stores/game';
	import { timerUrgency } from '$lib/stores/clock';
	import { latestSettlement } from '$lib/stores/settlement';
	import { historyStore } from '$lib/stores/history';
	import {
		formatTokenAmountFull, truncateAddress, solscanAddress,
	} from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';

	let { winBurst = false }: { winBurst?: boolean } = $props();

	let waiting = $derived($isActive && $deadline === 0);
	let active = $derived($isActive);
	let critical = $derived($timerUrgency === 'critical');

	// Between rounds: chain has flipped is_active=false. Show the
	// result of the just-ended round. game.round on chain is now N+1
	// (claim_pot bumped it) so the round we want is round-1.
	let settled = $derived($hasGameState && !$isActive && $round > 0);
	let justEndedRound = $derived($round > 0 ? $round - 1 : 0);

	interface SettledView {
		round: number;
		winner: string;
		winnerPayout: number;
		seedAmount: number;
		totalEntries: number;
	}
	let settledView = $derived<SettledView | undefined>((() => {
		const ls = $latestSettlement;
		if (ls && ls.round === justEndedRound) {
			return {
				round: ls.round,
				winner: ls.winner,
				winnerPayout: ls.winnerPayout,
				seedAmount: ls.seedAmount,
				totalEntries: ls.totalEntries,
			};
		}
		const h = $historyStore.rounds.find((r) => r.round === justEndedRound);
		if (h) {
			return {
				round: h.round,
				winner: h.winner,
				winnerPayout: h.winnerPayout,
				seedAmount: h.seedAmount,
				totalEntries: h.totalEntries,
			};
		}
		return undefined;
	})());

	// Retry the indexer load while we're settled but neither source
	// has a row yet. Same pattern as RoundOverBanner.svelte.
	let retryTimer: ReturnType<typeof setTimeout> | null = null;
	$effect(() => {
		if (!settled || settledView) {
			if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
			return;
		}
		if (retryTimer !== null) return;
		const poll = () => {
			historyStore.load().catch(() => {});
			retryTimer = setTimeout(poll, 3000);
		};
		retryTimer = setTimeout(poll, 3000);
		return () => {
			if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
		};
	});

	let label = $derived(waiting ? 'STARTING POT' : 'PRIZE POOL');
	let value = $derived(waiting ? $seedAmount : $potAmount);
</script>

{#if active}
<div class="flag" class:flag-waiting={waiting} class:flag-critical={critical} class:flag-burst={winBurst}>
	<div class="halo" aria-hidden="true"></div>
	<div class="label mono">{label}</div>
	<div class="value mono">{formatTokenAmountFull(value, DECIMALS)}</div>
	<div class="token mono">$CATCOIN</div>
</div>
{:else if settled}
<div class="flag flag-settled">
	<div class="halo" aria-hidden="true"></div>
	<div class="label mono">ROUND {justEndedRound} OVER</div>
	{#if settledView}
		<div class="winner-line">
			<a class="winner-addr mono" href={solscanAddress(settledView.winner)} target="_blank" rel="noopener noreferrer">
				{truncateAddress(settledView.winner)} &#x2197;
			</a>
		</div>
		<div class="payout mono">{formatTokenAmountFull(settledView.winnerPayout, DECIMALS)} $CATCOIN</div>
		<div class="meta mono">seed next round: {formatTokenAmountFull(settledView.seedAmount, DECIMALS)} · {settledView.totalEntries} entries</div>
	{:else}
		<div class="meta mono">Finalizing results...</div>
	{/if}
</div>
{/if}

<style>
	.flag {
		position: relative;
		padding: 18px 28px 14px 16px;
		background: var(--surface);
		border: 1px solid rgba(250, 204, 21, 0.45);
		border-top-left-radius: var(--radius);
		border-bottom-left-radius: var(--radius);
		text-align: center;
		box-shadow: 0 0 24px rgba(250, 204, 21, 0.14);
		overflow: hidden;
		clip-path: polygon(0 0, 100% 0, 92% 50%, 100% 100%, 0 100%);
	}
	.flag-waiting {
		border-color: rgba(103, 232, 249, 0.4);
		box-shadow: 0 0 24px rgba(103, 232, 249, 0.10);
	}
	.halo {
		position: absolute;
		top: 50%; left: 50%;
		transform: translate(-50%, -50%);
		width: 120%;
		height: 200%;
		background: radial-gradient(ellipse at center, rgba(250, 204, 21, 0.12), transparent 60%);
		pointer-events: none;
	}
	.flag-waiting .halo {
		background: radial-gradient(ellipse at center, rgba(103, 232, 249, 0.10), transparent 60%);
	}
	.label {
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 2px;
		color: var(--text-muted);
		position: relative;
	}
	.value {
		font-size: 44px;
		font-weight: 800;
		color: var(--accent-gold);
		line-height: 1.05;
		margin-top: 6px;
		position: relative;
		letter-spacing: -0.5px;
	}
	.flag-waiting .value { color: var(--accent-cyan); }
	.token {
		font-size: 11px;
		color: var(--text-secondary);
		letter-spacing: 1px;
		margin-top: 4px;
		position: relative;
	}
	@media (max-width: 360px) {
		.value { font-size: 36px; }
	}
	.flag-critical {
		border-color: rgba(248, 113, 113, 0.55);
		box-shadow: 0 0 32px rgba(248, 113, 113, 0.22);
		animation: pulse 1s ease-in-out infinite;
	}
	.flag-critical .value { color: var(--critical-red); }

	.flag-settled {
		border-color: rgba(250, 204, 21, 0.45);
	}
	.winner-line {
		margin-top: 4px;
		font-size: 14px;
		position: relative;
	}
	.winner-addr {
		color: var(--text-secondary);
		text-decoration: none;
	}
	.winner-addr:hover { color: var(--text-primary); text-decoration: underline; }
	.payout {
		font-size: 26px;
		font-weight: 800;
		color: var(--accent-gold);
		margin-top: 4px;
		position: relative;
	}
	.meta {
		font-size: 11px;
		color: var(--text-muted);
		letter-spacing: 1px;
		margin-top: 6px;
		position: relative;
	}
	.flag-burst {
		animation: flag-burst 0.6s ease-out;
	}
	@keyframes flag-burst {
		0%   { transform: scale(1); box-shadow: 0 0 24px rgba(250, 204, 21, 0.14); }
		40%  { transform: scale(1.12); box-shadow: 0 0 64px rgba(250, 204, 21, 0.55); }
		100% { transform: scale(1); box-shadow: 0 0 24px rgba(250, 204, 21, 0.14); }
	}
</style>
