<script lang="ts">
	import { onMount } from 'svelte';
	import { PublicKey } from '@solana/web3.js';
	import { isActive, lastBuyer } from '$lib/stores/game';
	import { publicKey } from '$lib/stores/wallet';
	import { playDethroneAlarm } from '$lib/utils/tick';
	import { track } from '$lib/analytics/events';
	import { truncateAddress, solscanAddress } from '$lib/utils/format';

	// Local bookkeeping. wasLastCat is non-reactive on purpose: only the
	// $effect below reads and writes it, and we never want a change to
	// it to retrigger the effect. visible drives the UI.
	let wasLastCat = false;
	let visible = $state(false);
	let stolenBy = $state<string>('');
	let stolenByFull = $state<string>('');
	let dismissTimer: ReturnType<typeof setTimeout> | null = null;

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
			<div class="subline">
				<a
					class="thief mono"
					href={solscanAddress(stolenByFull)}
					target="_blank"
					rel="noopener noreferrer"
				>{stolenBy}</a>
				just stole your throne.
			</div>
			<div class="cta">HURRY BACK IN OR LOSE THE POT</div>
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

	.subline {
		margin-top: 6px;
		font-size: 13px;
		color: rgba(255, 255, 255, 0.82);
	}

	.thief {
		color: #fca5a5;
		text-decoration: underline;
		text-decoration-color: rgba(252, 165, 165, 0.4);
		text-underline-offset: 2px;
	}
	.thief:hover { color: #fff; }

	.cta {
		margin-top: 12px;
		padding: 8px 12px;
		font-size: 14px;
		font-weight: 800;
		letter-spacing: 1.5px;
		color: #fff;
		background: rgba(239, 68, 68, 0.18);
		border: 1px dashed rgba(254, 202, 202, 0.5);
		border-radius: 8px;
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
		.subline { font-size: 12px; }
		.cta { font-size: 12px; }
	}
</style>
