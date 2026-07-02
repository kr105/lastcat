<script lang="ts">
	import { onMount } from 'svelte';
	import { PublicKey } from '@solana/web3.js';
	import { isActive, lastBuyer } from '$lib/stores/game';
	import { publicKey } from '$lib/stores/wallet';
	import { playerBalanceRaw } from '$lib/stores/balance';
	import { solBalanceLamports, solBalanceKnown } from '$lib/stores/solBalance';
	import { playDethroneAlarm } from '$lib/utils/tick';
	import { track } from '$lib/analytics/events';
	import { truncateAddress } from '$lib/utils/format';
	import { sendEnterRound } from '$lib/solana/actions';
	import { translateTxError } from '$lib/utils/txError';
	import { toastStore } from '$lib/stores/toast';
	import { profileStore } from '$lib/stores/profile';
	import { ENTRY_FEE_RAW, MIN_SOL_LAMPORTS } from '$lib/solana/constants';
	import PubkeyAvatar from './PubkeyAvatar.svelte';

	// Local bookkeeping. wasLastCat is non-reactive on purpose: only the
	// $effect below reads and writes it, and we never want a change to
	// it to retrigger the effect. visible drives the UI.
	let wasLastCat = false;
	let visible = $state(false);
	let stolenBy = $state<string>('');
	let stolenByFull = $state<string>('');
	let dismissTimer: ReturnType<typeof setTimeout> | null = null;
	let reclaiming = $state(false);

	// Block reclaim when SOL is known-low; while SOL is still loading, keep the
	// button actionable and let the click-time pre-flight check synchronously.
	let solBlocked = $derived($solBalanceKnown && $solBalanceLamports < MIN_SOL_LAMPORTS);
	let canReclaim = $derived($playerBalanceRaw >= ENTRY_FEE_RAW && !solBlocked);

	async function reclaim() {
		const pk = $publicKey;
		if (!pk || reclaiming) return;
		reclaiming = true;
		track('dethrone_reclaim_click');
		try {
			const sig = await sendEnterRound(pk);
			toastStore.show({ type: 'success', text: '👑 Throne reclaimed!', duration: 4000 });
			console.log('reclaim tx:', sig);
			hide();
		} catch (err) {
			const t = translateTxError(err);
			console.error('reclaim failed:', err);
			if (!t.userCancelled) {
				toastStore.show({ type: 'error', text: t.message, duration: 6000 });
			}
		} finally {
			reclaiming = false;
		}
	}

	function clearDismiss() {
		if (dismissTimer) {
			clearTimeout(dismissTimer);
			dismissTimer = null;
		}
	}

	function hide() {
		clearDismiss();
		visible = false;
	}

	$effect(() => {
		const pk = $publicKey;
		const lb = $lastBuyer;
		const active = $isActive;

		// Reset when we lose the signal: wallet disconnected, round not
		// active, or the chain hasn't reported a buyer yet. Without the
		// reset, a user who was Last Cat in round N and reconnects in
		// round N+1 would carry stale "was last cat" state into the new
		// round and fire a false alarm on the first enter.
		if (!pk || !active || !lb || lb.equals(PublicKey.default)) {
			wasLastCat = false;
			return;
		}

		const iAm = lb.equals(pk);

		if (iAm) {
			// User holds the throne. Track it AND close any lingering
			// alert from a previous dethrone (they reclaimed it).
			wasLastCat = true;
			if (visible) hide();
			return;
		}

		if (wasLastCat) {
			// Was the Last Cat, isn't anymore, round is still active, and
			// a real wallet (not the default all-zero key) took over.
			// Fire the alarm once per dethrone event.
			wasLastCat = false;
			const thiefB58 = lb.toBase58();
			stolenByFull = thiefB58;
			stolenBy = truncateAddress(thiefB58, 4);
			visible = true;
			playDethroneAlarm();
			track('dethrone_alert_shown');

			// Auto-dismiss so the banner doesn't linger forever if the
			// user is AFK. 20s is long enough to notice and react, short
			// enough to get out of the way if the round moves on.
			clearDismiss();
			dismissTimer = setTimeout(hide, 20000);
		}
	});

	onMount(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape' && visible) hide();
		};
		window.addEventListener('keydown', onKey);
		return () => {
			window.removeEventListener('keydown', onKey);
			clearDismiss();
		};
	});
</script>

{#if visible}
	<div class="dethrone-wrap" role="alert" aria-live="assertive">
		<div class="dethrone">
			<button class="close" onclick={hide} aria-label="Dismiss">×</button>
			<div class="icon" aria-hidden="true">⚠</div>
			<div class="headline">YOU ARE NO LONGER THE LAST CAT</div>
			<div class="thief-row">
				<button
					type="button"
					class="thief-avatar-btn"
					onclick={() => profileStore.show(stolenByFull)}
					aria-label="View profile"
				>
					<PubkeyAvatar pubkey={stolenByFull} size={42} />
				</button>
				<div class="thief-text">
					<button
						type="button"
						class="thief mono thief-btn"
						onclick={() => profileStore.show(stolenByFull)}
					>{stolenBy}</button>
					<span class="thief-verb">just stole your throne</span>
				</div>
			</div>
			<button
				class="reclaim"
				disabled={reclaiming || !canReclaim}
				onclick={reclaim}
			>
				{#if reclaiming}
					Confirming...
				{:else if solBlocked}
					Need SOL for fees
				{:else if !canReclaim}
					Need 1,000 $CATCOIN to reclaim
				{:else}
					⚡ RECLAIM THE THRONE
				{/if}
			</button>
		</div>
	</div>
{/if}

<style>
	.dethrone-wrap {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		z-index: 10000;
		display: grid;
		place-items: center;
		padding: 16px;
		pointer-events: none;
	}

	.dethrone {
		position: relative;
		pointer-events: auto;
		max-width: 520px;
		width: 100%;
		padding: 22px 28px 20px;
		background: linear-gradient(
			135deg,
			rgba(70, 10, 10, 0.96),
			rgba(35, 5, 15, 0.96)
		);
		border: 2px solid #ef4444;
		border-radius: 14px;
		text-align: center;
		color: #fff;
		backdrop-filter: blur(12px);
		-webkit-backdrop-filter: blur(12px);
		box-shadow:
			0 0 48px rgba(239, 68, 68, 0.55),
			0 16px 48px rgba(0, 0, 0, 0.6);
		animation:
			shake 0.55s cubic-bezier(0.36, 0.07, 0.19, 0.97) both,
			dangerPulse 1.2s ease-in-out infinite 0.55s;
	}

	.close {
		position: absolute;
		top: 6px;
		right: 10px;
		background: transparent;
		border: none;
		color: rgba(255, 255, 255, 0.6);
		font-size: 22px;
		line-height: 1;
		width: 28px;
		height: 28px;
		cursor: pointer;
		padding: 0;
	}
	.close:hover { color: #fff; }

	.icon {
		font-size: 34px;
		line-height: 1;
		margin-bottom: 8px;
		filter: drop-shadow(0 0 10px rgba(239, 68, 68, 0.8));
	}

	.headline {
		font-size: 20px;
		font-weight: 800;
		letter-spacing: 1px;
		color: #fecaca;
		text-shadow: 0 0 18px rgba(239, 68, 68, 0.7);
	}

	.thief-row {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 12px;
		margin-top: 10px;
		margin-bottom: 14px;
	}

	.thief-text {
		display: flex;
		flex-direction: column;
		text-align: left;
		gap: 2px;
	}

	.thief-verb {
		font-size: 12px;
		color: rgba(255, 255, 255, 0.7);
		letter-spacing: 0.3px;
	}

	.thief-avatar-btn {
		background: transparent;
		border: none;
		padding: 0;
		cursor: pointer;
		display: inline-flex;
	}

	.thief-btn {
		background: transparent;
		border: none;
		padding: 0;
		cursor: pointer;
		color: #fca5a5;
		text-decoration: underline;
		text-decoration-color: rgba(252, 165, 165, 0.4);
		text-underline-offset: 2px;
		font-size: inherit;
	}
	.thief-btn:hover { color: #fff; }

	.reclaim {
		display: block;
		width: 100%;
		padding: 12px 18px;
		font-size: 15px;
		font-weight: 800;
		letter-spacing: 1.5px;
		color: #1a0808;
		background: linear-gradient(135deg, #fde68a, #facc15);
		border: 1px solid rgba(255, 255, 255, 0.25);
		border-radius: 10px;
		cursor: pointer;
		transition: filter 0.15s, transform 0.15s;
		box-shadow: 0 8px 22px rgba(250, 204, 21, 0.35);
	}

	.reclaim:hover:not(:disabled) {
		filter: brightness(1.08);
		transform: translateY(-1px);
	}

	.reclaim:disabled {
		background: rgba(255, 255, 255, 0.08);
		color: rgba(255, 255, 255, 0.55);
		border-color: rgba(255, 255, 255, 0.12);
		box-shadow: none;
		cursor: not-allowed;
	}

	@keyframes shake {
		0%, 100% { transform: translate3d(0, 0, 0); }
		10% { transform: translate3d(-8px, 0, 0); }
		20% { transform: translate3d(9px, 0, 0); }
		30% { transform: translate3d(-9px, 0, 0); }
		40% { transform: translate3d(7px, 0, 0); }
		50% { transform: translate3d(-5px, 0, 0); }
		60% { transform: translate3d(4px, 0, 0); }
		70% { transform: translate3d(-3px, 0, 0); }
		80% { transform: translate3d(2px, 0, 0); }
		90% { transform: translate3d(-1px, 0, 0); }
	}

	@keyframes dangerPulse {
		0%, 100% {
			box-shadow:
				0 0 32px rgba(239, 68, 68, 0.45),
				0 16px 48px rgba(0, 0, 0, 0.6);
		}
		50% {
			box-shadow:
				0 0 60px rgba(239, 68, 68, 0.85),
				0 16px 48px rgba(0, 0, 0, 0.6);
		}
	}

	@media (max-width: 640px) {
		.dethrone {
			padding: 18px 18px 16px;
		}
		.headline { font-size: 17px; }
		.thief-verb { font-size: 11px; }
		.reclaim { font-size: 13px; padding: 11px 14px; }
	}
</style>
