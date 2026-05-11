<script lang="ts">
	import { page } from '$app/state';
	import { walletStore, isConnected, publicKey } from '$lib/stores/wallet';
	import { isActive, entryCount, winnerAmount, round } from '$lib/stores/game';
	import { secondsLeft } from '$lib/stores/clock';
	import { balanceStore, playerBalance, playerBalanceRaw } from '$lib/stores/balance';
	import { track } from '$lib/analytics/events';
	import { toastStore } from '$lib/stores/toast';
	import { calcTimeExtension } from '$lib/utils/timer';
	import { formatTokenAmountFull, formatTimerReset } from '$lib/utils/format';
	import { DECIMALS, ENTRY_FEE_DISPLAY, TRADE_LINKS } from '$lib/solana/constants';
	import { sendEnterRound } from '$lib/solana/actions';
	import { translateTxError } from '$lib/utils/txError';
	import type { CTAState } from '$lib/types';

	let confirming = $state(false);

	// Sim mode: `?sim=1` on /arena bypasses wallet + balance checks and
	// routes the click handler to the dev simulator. No real
	// transaction, no signature, no wallet popup.
	let simMode = $derived(page.url.searchParams.get('sim') === '1');

	// Entry fee in raw token units. Mirrors the on-chain min_buy
	// (1000 * 10^DECIMALS), defined once at initialize_game.
	const ENTRY_FEE_RAW = 1000 * 10 ** DECIMALS;
	// Wait for the first balance fetch before deciding "insufficient".
	// Without this gate, the warning flickers on for ~200ms after
	// connecting while the RPC call is in flight.
	let balanceKnown = $derived($balanceStore.lastUpdated > 0);
	let insufficientFunds = $derived(
		!simMode && $isConnected && balanceKnown && $playerBalanceRaw < ENTRY_FEE_RAW
	);

	// Show the CTA whenever the chain says the round is active. We
	// explicitly do NOT gate on `secondsLeft > 0`: the Solana slot
	// clock and our local clock can drift by a second or two, and
	// even past the on-chain deadline the program keeps accepting
	// entries until `claim_pot` actually runs (cranker grace window
	// + RPC latency). Hiding the button at local 00:00 locks users
	// out of entries the chain would happily accept. that was a
	// real incident where players "lost" rounds they thought they
	// were in time for.
	//
	// Once the chain flips `is_active=false` (post-claim_pot), the
	// round is truly done and the CTA disappears.
	let roundLive = $derived($isActive);

	let ctaState: CTAState = $derived.by(() => {
		if (!simMode && !$isConnected) return 'not-connected';
		if (confirming) return 'confirming';
		if (insufficientFunds) return 'enter'; // visually still gold; copy + click handler differ
		// Treat the 15-seconds-left band AND the post-zero waiting
		// phase as "critical" visually. `secondsLeft === -1` is the
		// "waiting for first entry" sentinel (fresh round, deadline=0)
		// is not urgent, so keep it out of the critical branch.
		if ($secondsLeft >= 0 && $secondsLeft < 15) return 'enter-critical';
		return 'enter';
	});

	let subInfo: string = $derived.by(() => {
		if (ctaState === 'not-connected') return '';
		if (ctaState === 'confirming') return 'Waiting for confirmation...';
		if (ctaState === 'enter' || ctaState === 'enter-critical') {
			const reset = calcTimeExtension($entryCount + 1);
			return `Pay ${ENTRY_FEE_DISPLAY} · Reset ${formatTimerReset(reset)} · Win ${formatTokenAmountFull($winnerAmount, DECIMALS)}`;
		}
		return '';
	});

	// Secondary "odds" line. If you enter now, the next contender has
	// exactly this many seconds to dethrone you before you collect the
	// pot. With the 5s floor on a high-entry round this becomes a
	// hairtrigger window, which is the point.
	let oddsInfo: string = $derived.by(() => {
		if (ctaState !== 'enter' && ctaState !== 'enter-critical') return '';
		const reset = calcTimeExtension($entryCount + 1);
		if (reset <= 5) {
			return `Enter now and the next cat has only ${reset}s to reply`;
		}
		return `Enter now and the next cat has ${formatTimerReset(reset)} to reply`;
	});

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

		// Sim mode shortcut: no wallet, no chain, no signature. Push a
		// synthetic entry into the dev simulator and surface a toast.
		if (simMode) {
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

		confirming = true;
		try {
			const sig = await sendEnterRound(pk);
			track('enter_round_submitted', {
				round: $round,
				signature: sig,
			});
			// Refresh wallet balance so the new value (old minus 1,000)
			// shows up immediately instead of after the next 15s poll tick.
			balanceStore.refresh().catch(() => {});
			toastStore.show({
				type: 'success',
				text: '👑 Entry submitted!',
				duration: 4000,
			});
			console.log('enter_round tx:', sig);
			// We intentionally don't await confirmation. the live
			// onAccountChange subscription will reflect the new state as
			// soon as the chain commits. Drop the confirming flag now so
			// the next entry can be queued (the user might want to retry
			// or stack entries quickly in the final seconds).
		} catch (err) {
			const translated = translateTxError(err);
			// Log the raw error unconditionally. even user cancellations
			// can be useful when debugging a flaky wallet popup.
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
	{#if subInfo}
		<div class="cta-subinfo">{subInfo}</div>
	{/if}
	{#if oddsInfo}
		<div class="cta-odds" class:cta-odds-critical={ctaState === 'enter-critical'}>{oddsInfo}</div>
	{/if}
	{#if $isConnected && balanceKnown}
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

	.cta-odds {
		font-size: 11px;
		color: var(--accent-cyan);
		margin-bottom: 8px;
		font-family: var(--font-mono);
		letter-spacing: 0.4px;
	}

	.cta-odds-critical {
		color: var(--critical-red);
		font-weight: 700;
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
