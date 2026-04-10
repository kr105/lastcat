<script lang="ts">
	import { walletStore, isConnected, publicKey } from '$lib/stores/wallet';
	import { isActive, deadline, lastBuyer, entryCount, winnerAmount } from '$lib/stores/game';
	import { secondsLeft } from '$lib/stores/clock';
	import { toastStore } from '$lib/stores/toast';
	import { calcTimeExtension } from '$lib/utils/timer';
	import { formatTokenAmountFull, formatTimerReset } from '$lib/utils/format';
	import { DECIMALS, ENTRY_FEE_DISPLAY } from '$lib/solana/constants';
	import { sendEnterRound } from '$lib/solana/actions';
	import { translateTxError } from '$lib/utils/txError';
	import type { CTAState } from '$lib/types';

	let confirming = $state(false);

	// Show the CTA whenever the round is active. "Active" includes both
	// the ticking-down state (`secondsLeft > 0`) and the
	// waiting-for-first-entry state (`deadline === 0`, which makes
	// `secondsLeft === -1`). The player CAN enter during the waiting
	// state — that's the entry that starts the countdown.
	//
	// Every other lifecycle state (expired, between rounds, settling)
	// is bot-owned and the frontend has nothing to offer the user — the
	// RoundOverBanner shows the appropriate passive status above the fold.
	let roundLive = $derived($isActive && ($deadline === 0 || $secondsLeft > 0));

	let ctaState: CTAState = $derived.by(() => {
		if (!$isConnected) return 'not-connected';
		if (confirming) return 'confirming';

		// Round ended: settlement is handled exclusively by the off-chain
		// bot. The frontend shows a passive "settling…" status — never a
		// clickable settle button, winner or not.
		if ($deadline > 0 && $secondsLeft <= 0) return 'expired';

		if ($secondsLeft < 15) return 'enter-critical';
		return 'enter';
	});

	let subInfo: string = $derived.by(() => {
		if (ctaState === 'not-connected') return '';
		if (ctaState === 'confirming') return 'Waiting for confirmation...';
		if (ctaState === 'enter' || ctaState === 'enter-critical') {
			const reset = calcTimeExtension($entryCount + 1);
			return `Pay ${ENTRY_FEE_DISPLAY} · Reset ${formatTimerReset(reset)} · Win ${formatTokenAmountFull($winnerAmount, DECIMALS)}`;
		}
		if (ctaState === 'expired') {
			const youWon = !!($publicKey && $lastBuyer && $publicKey.equals($lastBuyer));
			return youWon
				? `You won ${formatTokenAmountFull($winnerAmount, DECIMALS)} $CAT. Payout incoming…`
				: 'Round ended. Settling on-chain…';
		}
		return '';
	});

	async function handleClick() {
		if (ctaState === 'not-connected') {
			walletStore.connect();
			return;
		}
		if (ctaState !== 'enter' && ctaState !== 'enter-critical') {
			// Confirming / expired are non-actionable from the UI by design.
			return;
		}
		const pk = $publicKey;
		if (!pk) return;

		confirming = true;
		try {
			const sig = await sendEnterRound(pk);
			toastStore.show({
				type: 'success',
				text: '👑 Entry submitted!',
				duration: 4000,
			});
			console.log('enter_round tx:', sig);
			// We intentionally don't await confirmation — the live
			// onAccountChange subscription will reflect the new state as
			// soon as the chain commits. Drop the confirming flag now so
			// the next entry can be queued (the user might want to retry
			// or stack entries quickly in the final seconds).
		} catch (err) {
			const translated = translateTxError(err);
			// Log the raw error unconditionally — even user cancellations
			// can be useful when debugging a flaky wallet popup.
			console.error('enter_round failed:', err);
			if (!translated.userCancelled) {
				toastStore.show({
					type: 'error',
					text: translated.message,
					duration: 6000,
				});
			}
		} finally {
			confirming = false;
		}
	}
</script>

{#if roundLive}
<div class="sticky-cta">
	{#if subInfo}
		<div class="cta-subinfo">{subInfo}</div>
	{/if}

	<button
		class="cta-button"
		class:cta-gold={ctaState === 'enter'}
		class:cta-red={ctaState === 'enter-critical'}
		class:cta-pulse={ctaState === 'enter' || ctaState === 'enter-critical'}
		class:cta-confirming={ctaState === 'confirming' || ctaState === 'expired'}
		disabled={ctaState === 'confirming' || ctaState === 'expired'}
		onclick={handleClick}
	>
		{#if ctaState === 'not-connected'}
			Connect wallet to play
		{:else if ctaState === 'confirming'}
			Confirming...
		{:else if ctaState === 'enter'}
			⚡ Enter · {ENTRY_FEE_DISPLAY} $CAT
		{:else if ctaState === 'enter-critical'}
			⚡ Enter NOW · {ENTRY_FEE_DISPLAY} $CAT
		{:else if ctaState === 'expired'}
			<span class="spinner"></span> Settling round…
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
