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

	let ctaState = $derived((): CTAState => {
		if (!$isConnected) return 'not-connected';
		if (confirming) return 'confirming';

		if (!$isActive) {
			if ($seedAmount >= MIN_BUY) return 'start-round';
			return 'seed-round';
		}

		if ($deadline > 0 && $secondsLeft <= 0) {
			if ($publicKey && $lastBuyer && $publicKey.equals($lastBuyer)) return 'claim-winner';
			return 'claim-settle';
		}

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
		if (state === 'claim-winner') return `Claim your prize: ${formatTokenAmountFull($winnerAmount, DECIMALS)} $CAT!`;
		if (state === 'claim-settle') return 'Settle the round for the winner';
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

<div class="sticky-cta">
	{#if subInfo()}
		<div class="cta-subinfo">{subInfo()}</div>
	{/if}

	<button
		class="cta-button"
		class:cta-gold={ctaState() === 'enter' || ctaState() === 'start-round'}
		class:cta-red={ctaState() === 'enter-critical'}
		class:cta-green={ctaState() === 'claim-winner'}
		class:cta-cyan={ctaState() === 'claim-settle' || ctaState() === 'seed-round'}
		class:cta-pulse={ctaState() === 'enter' || ctaState() === 'enter-critical'}
		class:cta-confirming={ctaState() === 'confirming'}
		disabled={ctaState() === 'confirming'}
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
		{:else if ctaState() === 'claim-winner'}
			🏆 Claim Your Prize!
		{:else if ctaState() === 'claim-settle'}
			Settle Round
		{:else if ctaState() === 'start-round'}
			Start Next Round →
		{:else if ctaState() === 'seed-round'}
			Seed the next round
		{/if}
	</button>
</div>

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

	.cta-green {
		background: linear-gradient(135deg, var(--success-green), #22c55e);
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

	@media (max-width: 640px) {
		.sticky-cta {
			padding: 12px 16px 20px;
		}
		.cta-button {
			font-size: 15px;
			padding: 14px 24px;
		}
	}
</style>
