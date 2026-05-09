<script lang="ts">
	import { potAmount, isActive, deadline, seedAmount } from '$lib/stores/game';
	import { formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
	import { timerUrgency } from '$lib/stores/clock';

	// Three live variants:
	//   waiting (deadline === 0):   show seed_amount as STARTING POT
	//   active  (deadline > 0):     show pot_amount as PRIZE POOL
	//   between rounds:             handled by the parent (different render entirely)
	let waiting = $derived($isActive && $deadline === 0);
	let live = $derived($isActive);
	let label = $derived(waiting ? 'STARTING POT' : 'PRIZE POOL');
	let value = $derived(waiting ? $seedAmount : $potAmount);
	let critical = $derived($timerUrgency === 'critical');
</script>

{#if live}
<div class="flag" class:flag-waiting={waiting} class:flag-critical={critical}>
	<div class="halo" aria-hidden="true"></div>
	<div class="label mono">{label}</div>
	<div class="value mono">{formatTokenAmountFull(value, DECIMALS)}</div>
	<div class="token mono">$CATCOIN</div>
</div>
{/if}

<style>
	.flag {
		position: relative;
		padding: 18px 16px 14px;
		background: var(--surface);
		border: 1px solid rgba(250, 204, 21, 0.45);
		border-radius: var(--radius);
		text-align: center;
		box-shadow: 0 0 24px rgba(250, 204, 21, 0.14);
		overflow: hidden;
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
</style>
