<script lang="ts">
	import { page } from '$app/state';
	import { isSimMode } from '$lib/dev/sim';
	import { walletStore, isConnected, publicKey } from '$lib/stores/wallet';
	import { isActive, entryCount, round } from '$lib/stores/game';
	import { secondsLeft } from '$lib/stores/clock';
	import { playerBalanceRaw, balanceKnown } from '$lib/stores/balance';
	import { solBalanceLamports, solBalanceKnown } from '$lib/stores/solBalance';
	import { track } from '$lib/analytics/events';
	import { toastStore } from '$lib/stores/toast';
	import { formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS, ENTRY_FEE_DISPLAY, TRADE_LINKS, ENTRY_FEE_RAW, MIN_SOL_LAMPORTS } from '$lib/solana/constants';
	import { sendEnterRound } from '$lib/solana/actions';
	import { translateTxError } from '$lib/utils/txError';
	import type { CTAState } from '$lib/types';

	let confirming = $state(false);

	// Sim mode skips the wallet and balance checks and sends clicks to
	// the dev simulator instead of the chain.
	let simMode = $derived(isSimMode(page.url));

	// Wait for the first balance fetch before deciding "insufficient".
	// Without this gate, the warning flickers on for ~200ms after
	// connecting while the RPC call is in flight.
	let insufficientFunds = $derived(
		!simMode && $isConnected && $balanceKnown && $playerBalanceRaw < ENTRY_FEE_RAW
	);
	// Low SOL for network fees. Only meaningful once the first SOL fetch lands;
	// the click handler's pre-flight is the authoritative gate, this is just a
	// proactive heads-up.
	let lowSol = $derived($solBalanceKnown && $solBalanceLamports < MIN_SOL_LAMPORTS);

	// Gate on is_active, not secondsLeft: the chain can still accept an
	// entry for a second or two after the local clock reads 00:00.
	let roundLive = $derived($isActive);

	let ctaState: CTAState = $derived.by(() => {
		if (!simMode && !$isConnected) return 'not-connected';
		if (confirming) return 'confirming';
		if (insufficientFunds) return 'enter'; // visually still gold; copy + click handler differ
		// Under 15s (including 00:00) is critical. secondsLeft is -1 while
		// the round waits for its first entry, which is not urgent.
		if ($secondsLeft >= 0 && $secondsLeft < 15) return 'enter-critical';
		return 'enter';
	});

	let confirmingHint: string = $derived(
		ctaState === 'confirming' ? 'Waiting for confirmation...' : ''
	);

	async function handleClick() {
		if (ctaState === 'not-connected') {
			track('wallet_connect_click', { from: 'sticky_cta' });
			walletStore.connect();
			return;
		}
		if (ctaState !== 'enter' && ctaState !== 'enter-critical') {
			// 'confirming' is the only other state and it's non-actionable.
			return;
		}
		if (insufficientFunds) {
			// Open Pump.fun in a new tab so the user can buy more.
			track('insufficient_funds_click', {
				balance: $playerBalanceRaw,
				needed: ENTRY_FEE_RAW,
			});
			window.open(TRADE_LINKS.pumpfun, '_blank', 'noopener');
			return;
		}

		// Sim mode: push a synthetic entry into the dev simulator instead of
		// sending a transaction. The static DEV check keeps the simulator
		// out of production bundles.
		if (import.meta.env.DEV && simMode) {
			const { triggerSimEntryAsYou } = await import('$lib/dev/simulate');
			triggerSimEntryAsYou();
			toastStore.show({
				type: 'success',
				text: '👑 Entry submitted! (sim)',
				duration: 2500,
			});
			return;
		}

		const pk = $publicKey;
		if (!pk) return;

		track('enter_round_click', {
			round: $round,
			entries_before: $entryCount,
			seconds_left: Math.max(0, Math.floor($secondsLeft)),
		});

		// sendEnterRound resolves once the tx is sent, not confirmed. The
		// account subscription shows the entry when it lands, so the
		// button frees up right away for another entry.
		confirming = true;
		try {
			await sendEnterRound(pk);
			track('enter_round_submitted', { round: $round });
			toastStore.show({
				type: 'success',
				text: '👑 Entry submitted!',
				duration: 4000,
			});
		} catch (err) {
			const translated = translateTxError(err);
			// Logged even for user cancellations, to debug flaky wallet popups.
			console.error('enter_round failed:', err);
			track('enter_round_failed', {
				round: $round,
				reason: translated.message,
				user_cancelled: translated.userCancelled,
			});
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
	{#if confirmingHint}
		<div class="cta-subinfo">{confirmingHint}</div>
	{/if}
	{#if $isConnected && $balanceKnown}
		<div
			class="cta-balance"
			class:cta-balance-low={insufficientFunds}
		>
			Wallet · <span class="mono">{formatTokenAmountFull($playerBalanceRaw, DECIMALS)} $CATCOIN</span>
			{#if insufficientFunds}
				<span class="cta-balance-warn">need {ENTRY_FEE_DISPLAY}</span>
			{/if}
		</div>
	{/if}

	{#if lowSol}
		<div class="cta-balance cta-balance-low">
			⚠ Low SOL for network fees. Top up to enter
		</div>
	{/if}

	<button
		class="cta-button"
		class:cta-gold={ctaState === 'enter' && !insufficientFunds}
		class:cta-red={ctaState === 'enter-critical' && !insufficientFunds}
		class:cta-buy={insufficientFunds}
		class:cta-pulse={(ctaState === 'enter' || ctaState === 'enter-critical') && !insufficientFunds}
		class:cta-confirming={ctaState === 'confirming'}
		disabled={ctaState === 'confirming'}
		onclick={handleClick}
	>
		{#if ctaState === 'not-connected'}
			Connect wallet to play
		{:else if ctaState === 'confirming'}
			Confirming...
		{:else if insufficientFunds}
			Buy $CATCOIN to enter →
		{:else if ctaState === 'enter'}
			⚡ Enter · {ENTRY_FEE_DISPLAY} $CATCOIN
		{:else if ctaState === 'enter-critical'}
			⚡ Enter NOW · {ENTRY_FEE_DISPLAY} $CATCOIN
		{/if}
	</button>
</div>
{/if}

<style>
	.sticky-cta {
		position: sticky;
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
		margin-bottom: 4px;
		font-family: var(--font-mono);
	}

	.cta-balance {
		font-size: 11px;
		color: var(--text-muted);
		margin-bottom: 8px;
		font-family: var(--font-mono);
	}

	.cta-balance-low {
		color: var(--warning-orange, #f59e0b);
	}

	.cta-balance-warn {
		margin-left: 6px;
		padding: 2px 8px;
		border-radius: 999px;
		background: rgba(245, 158, 11, 0.15);
		border: 1px solid rgba(245, 158, 11, 0.4);
		font-size: 10px;
		letter-spacing: 0.5px;
		text-transform: uppercase;
	}

	.cta-buy {
		background: linear-gradient(135deg, #67e8f9, #06b6d4);
		color: #001318;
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
