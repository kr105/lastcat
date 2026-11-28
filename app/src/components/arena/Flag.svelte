<script lang="ts">
	import {
		potAmount, isActive, deadline, round, hasGameState,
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
	// has a row yet. Same retry-until-loaded pattern the round-end
	// screen uses.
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
	// Both states read pot_amount: start_round moves seed_vault → vault
	// immediately, so the starting pot lives in pot_amount (seed_amount
	// is 0 from that moment until the round settles).
	let value = $derived($potAmount);
</script>

{#if active}
<!-- Active state: no card, no border, just the pot screaming. Three
     centered stacked lines: tiny label, huge value, small token. -->
<div class="pot" class:pot-waiting={waiting} class:pot-critical={critical} class:pot-burst={winBurst}>
	<div class="label mono">{label}</div>
	<div class="value mono">{formatTokenAmountFull(value, DECIMALS)}</div>
	<div class="token mono">$CATCOIN</div>
</div>
{:else if settled}
<!-- Settled state keeps a card because it carries multiple lines
     (winner address, payout, seed, entries) that need a frame. -->
<div class="settled">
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
	/* Active pot. Big naked number on the dark panel. No card, no
	   border. Three stacked lines, each centered: tiny label, huge
	   value, small token. The whole .pot is a flex column so the
	   children center horizontally regardless of their own widths. */
	.pot {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 6px;
		width: 100%;
		padding: 6px 12px;
		text-align: center;
	}
	.label {
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 2.5px;
		color: var(--text-muted);
		text-transform: uppercase;
	}
	.value {
		font-family: var(--font-numeral);
		font-size: 64px;
		font-weight: 700;
		color: var(--accent-gold);
		line-height: 1;
		letter-spacing: -1.5px;
		font-variant-numeric: lining-nums tabular-nums;
		text-shadow:
			0 0 30px rgba(217, 164, 65, 0.3),
			0 2px 0 var(--gold-deep),
			0 4px 14px rgba(0, 0, 0, 0.6);
		transition: color 0.3s, text-shadow 0.3s;
	}
	.token {
		font-size: 12px;
		font-weight: 700;
		color: var(--text-secondary);
		letter-spacing: 1.5px;
	}
	.pot-waiting .value {
		color: var(--accent-cyan);
		text-shadow:
			0 0 30px rgba(233, 196, 106, 0.3),
			0 2px 0 var(--gold-deep),
			0 4px 14px rgba(0, 0, 0, 0.6);
	}
	.pot-critical .value {
		color: var(--critical-red);
		text-shadow:
			0 0 38px rgba(248, 113, 113, 0.48),
			0 4px 12px rgba(0, 0, 0, 0.6);
		animation: pot-pulse 1s ease-in-out infinite;
	}
	@keyframes pot-pulse {
		0%, 100% { transform: scale(1); }
		50%      { transform: scale(1.025); }
	}
	.pot-burst {
		animation: pot-burst 0.6s ease-out;
	}
	@keyframes pot-burst {
		0%   { transform: scale(1); }
		40%  { transform: scale(1.14); }
		100% { transform: scale(1); }
	}

	@media (max-width: 480px) {
		.value { font-size: 44px; }
	}
	@media (max-width: 360px) {
		.value { font-size: 38px; }
	}

	/* Settled state. Has a card because it carries 4 lines of info. */
	.settled {
		position: relative;
		padding: 16px 18px 14px;
		background: rgba(15, 18, 30, 0.6);
		border: 1px solid rgba(250, 204, 21, 0.4);
		border-radius: var(--radius);
		text-align: center;
		box-shadow: 0 0 24px rgba(250, 204, 21, 0.12);
	}
	.settled .label {
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 2px;
		color: var(--text-muted);
	}
	.winner-line {
		margin-top: 4px;
		font-size: 14px;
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
	}
	.meta {
		font-size: 11px;
		color: var(--text-muted);
		letter-spacing: 1px;
		margin-top: 6px;
	}
</style>
