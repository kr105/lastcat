<script lang="ts">
	import { walletStore, isConnected, publicKey } from '$lib/stores/wallet';
	import { isActive, deadline, lastBuyer, entryCount, winnerAmount, seedAmount, potAmount } from '$lib/stores/game';
	import { secondsLeft, timerUrgency } from '$lib/stores/clock';
	import { calcTimeExtension } from '$lib/utils/timer';
	import { formatTokenAmountFull, formatTimerReset } from '$lib/utils/format';
	import { DECIMALS, MIN_BUY, ENTRY_FEE_DISPLAY } from '$lib/solana/constants';
	import type { CTAState } from '$lib/types';
	import { PublicKey } from '@solana/web3.js';

	let confirming = $state(false);

	// Hide the sticky CTA entirely when there's no live round to act on.
	let roundLive = $derived($isActive && $secondsLeft > 0);

	let ctaState = $derived((): CTAState => {
		if (!$isConnected) return 'not-connected';
		if (confirming) return 'confirming';

		if (!$isActive) {
			if ($seedAmount >= MIN_BUY) return 'start-round';
			return 'seed-round';
		}

		// Round ended: payout is handled by an off-chain bot calling claim_pot.
		// The frontend shows a passive "settling…" status — there is nothing
		// for the player to click here, winner or not.
		if ($deadline > 0 && $secondsLeft <= 0) return 'expired';

		if ($secondsLeft > 0 && $secondsLeft < 15) return 'enter-critical';
		return 'enter';
	});

	let subInfo = $derived(() => {
		const state = ctaState();
		if (state === 'not-connected') return '';
		if (state === 'confirming') return 'Waiting for confirmation...';
		if (state === 'enter' || state === 'enter-critical') {
			const reset = calcTimeExtension($entryCount + 1);
			return `Pay ${ENTRY_FEE_DISPLAY} · Reset ${formatTimerReset(reset)} · Win ${formatTokenAmountFull($winnerAmount, DECIMALS)}`;
		}
		if (state === 'expired') {
			const youWon = $publicKey && $lastBuyer && $publicKey.equals($lastBuyer);
			return youWon
				? `You won ${formatTokenAmountFull($winnerAmount, DECIMALS)} $CAT — payout incoming…`
				: 'Round ended — settling on-chain…';
		}
		if (state === 'start-round') return 'Start the next round from the seed pot';
		if (state === 'seed-round') return 'Deposit $CAT to seed the next round';
		return '';
	});

	function handleClick() {
		const state = ctaState();
		if (state === 'not-connected') {
			walletStore.connect();
			return;
		}
		// TODO: wire to actual Solana transactions
		console.log('CTA action:', state);
	}
</script>

{#if roundLive}
<div class="sticky-cta">
	{#if subInfo()}
		<div class="cta-subinfo">{subInfo()}</div>
	{/if}

	<button
		class="cta-button"
		class:cta-gold={ctaState() === 'enter' || ctaState() === 'start-round'}
		class:cta-red={ctaState() === 'enter-critical'}
		class:cta-cyan={ctaState() === 'seed-round'}
		class:cta-pulse={ctaState() === 'enter' || ctaState() === 'enter-critical'}
		class:cta-confirming={ctaState() === 'confirming' || ctaState() === 'expired'}
		disabled={ctaState() === 'confirming' || ctaState() === 'expired'}
		onclick={handleClick}
	>
		{#if ctaState() === 'not-connected'}
			Connect wallet to play
		{:else if ctaState() === 'confirming'}
			Confirming...
		{:else if ctaState() === 'enter'}
			⚡ Enter — {ENTRY_FEE_DISPLAY} $CAT
		{:else if ctaState() === 'enter-critical'}
			⚡ Enter NOW — {ENTRY_FEE_DISPLAY} $CAT
		{:else if ctaState() === 'expired'}
			<span class="spinner"></span> Settling round…
		{:else if ctaState() === 'start-round'}
			Start Next Round →
		{:else if ctaState() === 'seed-round'}
			Seed the next round
		{/if}
	</button>
</div>
{/if}

<style>
	.sticky-cta {
		position: fixed;
		bottom: 0;
		left: 0;
		right: 0;
		padding: 12px 24px 24px;
		background: linear-gradient(to top, var(--bg) 70%, transparent);
		z-index: 90;
		text-align: center;
	}

	.cta-subinfo {
		font-size: 12px;
		color: var(--text-muted);
		margin-bottom: 8px;
		font-family: var(--font-mono);
	}

	.cta-button {
		width: 100%;
		max-width: 560px;
		padding: 16px 32px;
		border-radius: var(--radius);
		font-size: 17px;
		font-weight: 700;
		color: #000;
		transition: all 0.2s;
	}

	.cta-button:hover:not(:disabled) {
		filter: brightness(1.1);
		transform: translateY(-1px);
	}

	.cta-button:active:not(:disabled) {
		transform: translateY(0);
	}

	.cta-gold {
		background: linear-gradient(135deg, var(--accent-gold), #f59e0b);
	}

	.cta-red {
		background: linear-gradient(135deg, var(--critical-red), #ef4444);
		color: white;
	}

	.cta-cyan {
		background: linear-gradient(135deg, var(--accent-cyan), #22d3ee);
	}

	.cta-confirming {
		background: var(--surface);
		border: 1px solid var(--surface-border);
		color: var(--text-muted);
		cursor: not-allowed;
	}

	.cta-pulse {
		animation: pulse 2s ease-in-out infinite;
	}

	.spinner {
		display: inline-block;
		width: 12px;
		height: 12px;
		border: 2px solid currentColor;
		border-top-color: transparent;
		border-radius: 50%;
		animation: spin 0.9s linear infinite;
		vertical-align: -2px;
		margin-right: 6px;
	}

	@keyframes spin {
		to { transform: rotate(360deg); }
	}

	@media (max-width: 640px) {
		.sticky-cta {
			padding: 10px 14px 16px;
		}
		.cta-button {
			font-size: 15px;
			padding: 14px 24px;
		}
	}

	@media (max-width: 360px) {
		.sticky-cta {
			padding: 8px 12px 12px;
		}
		.cta-subinfo {
			font-size: 11px;
			margin-bottom: 6px;
		}
		.cta-button {
			font-size: 14px;
			padding: 12px 18px;
		}
	}
</style>
