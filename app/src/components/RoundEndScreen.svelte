<script lang="ts">
	import { untrack } from 'svelte';
	import { truncateAddress, formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
	import { latestSettlement } from '$lib/stores/settlement';
	import { profileStore } from '$lib/stores/profile';
	import ShareCard from './ShareCard.svelte';

	interface Props {
		visible?: boolean;
		round?: number;
		winner?: string;
		winnerPayout?: number;
		finalPot?: number;
		seedCut?: number;
		burnCut?: number;
		totalEntries?: number;
		userWon?: boolean;
		onNext?: () => void;
	}

	let {
		visible = false,
		round = 0,
		winner = '',
		winnerPayout = 0,
		finalPot = 0,
		seedCut = 0,
		burnCut = 0,
		totalEntries = 0,
		userWon = false,
		onNext = () => {},
	}: Props = $props();

	// The pool row isn't carried as its own prop -- it's whatever's left of
	// finalPot after the other three cuts, per the on-chain RoundWon event
	// (winner 60% fixed, burn 10% fixed, seed floor 10%+, held-time pool
	// 0-20%). Computing it here instead of threading a 5th number through
	// keeps the settlement store's shape (settlement.ts) as the single
	// source of truth. Clamped at 0 as a defensive floor against any
	// upstream rounding blip; it should always land exact for lamports.
	let poolCut = $derived(Math.max(0, finalPot - winnerPayout - seedCut - burnCut));

	const loserLines = [
		'So close, yet so far...',
		'The cat slipped through your paws.',
		'Almost had it. Almost.',
		'Better luck next round, hooman.',
		'A wild cat outlasted you.',
		'You blinked. They pounced.',
	];
	// Re-roll the flavor line each time the modal opens. a plain $derived
	// with no reactive deps would lock in on first mount and never change.
	let randomLoserLine = $state(loserLines[0]);

	let dialogEl: HTMLDivElement | undefined = $state();
	let lastFocused: Element | null = null;

	// Payout phase for the winner. The cranker (backend/indexer/src/
	// cranker.ts) runs claim_pot off-chain and emits a RoundWon event
	// that reaches us through the onLogs subscription → settlementStore.
	// We watch that store for a matching round number and flip to
	// "confirmed". The "stuck" phase is the fallback when no settlement
	// arrives within STUCK_THRESHOLD_MS. surfaced as "cranker offline?"
	// so the user knows why the screen is hanging.
	let payoutPhase = $state<'processing' | 'confirmed' | 'stuck'>('processing');
	let stuckTimer: ReturnType<typeof setTimeout> | null = null;
	const STUCK_THRESHOLD_MS = 10_000;

	$effect(() => {
		if (visible) {
			randomLoserLine = loserLines[Math.floor(Math.random() * loserLines.length)];
			lastFocused = document.activeElement;
			// Focus the dialog after mount so screen readers announce it.
			queueMicrotask(() => dialogEl?.focus());

			if (userWon) {
				// Check if the settlement for *this* round already arrived
				// before the modal opened (rare but possible if the cranker
				// is very fast). Peek without creating a reactive dep so
				// the effect only runs on `visible` transitions.
				const existing = untrack(() => $latestSettlement);
				if (existing && existing.round === round) {
					payoutPhase = 'confirmed';
				} else {
					payoutPhase = 'processing';
					if (stuckTimer) clearTimeout(stuckTimer);
					stuckTimer = setTimeout(() => {
						// Only escalate to "stuck" if we're still processing.
						// A RoundWon event that arrived in the meantime will
						// have already flipped the phase below.
						if (payoutPhase === 'processing') payoutPhase = 'stuck';
						stuckTimer = null;
					}, STUCK_THRESHOLD_MS);
				}
			}
		} else {
			if (lastFocused instanceof HTMLElement) {
				lastFocused.focus();
				lastFocused = null;
			}
			if (stuckTimer) {
				clearTimeout(stuckTimer);
				stuckTimer = null;
			}
		}
	});

	// Reactive watch for RoundWon events that arrive *while* the modal
	// is open. The settlement store is updated by the onLogs
	// subscription when the cranker's claim_pot tx lands.
	$effect(() => {
		if (!visible || !userWon) return;
		const s = $latestSettlement;
		if (!s || s.round !== round) return;
		payoutPhase = 'confirmed';
		if (stuckTimer) {
			clearTimeout(stuckTimer);
			stuckTimer = null;
		}
	});

	function handleKey(e: KeyboardEvent) {
		if (!visible) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			onNext();
		}
	}
</script>

<svelte:window onkeydown={handleKey} />

{#if visible}
	<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
	<div class="overlay" role="presentation" onclick={onNext}>
		<div
			bind:this={dialogEl}
			class="end-card animate-scale-in"
			class:lost={!userWon}
			role="dialog"
			aria-modal="true"
			aria-labelledby="round-end-title"
			tabindex="-1"
			onclick={(e) => e.stopPropagation()}
			onkeydown={(e) => e.stopPropagation()}
		>
			<div id="round-end-title" class="end-label">
				{userWon ? '👑 YOU WON 👑' : 'ROUND OVER'}
			</div>

			<div class="trophy" class:sad={!userWon} aria-hidden="true">
				{userWon ? '🏆' : '😿'}
			</div>

			{#if userWon}
				<button
					type="button"
					class="winner-addr mono profile-btn"
					onclick={() => profileStore.show(winner)}
					title="View profile"
				>
					{truncateAddress(winner, 6)}
				</button>
				<div class="winner-amount mono text-gold">
					{formatTokenAmountFull(winnerPayout, DECIMALS)} $CATCOIN
				</div>
			{:else}
				<div class="loser-line">{randomLoserLine}</div>
				<div class="loser-sub mono">
					Winner:
					<button
						type="button"
						class="text-gold profile-btn"
						onclick={() => profileStore.show(winner)}
						title="View profile"
					>
						{truncateAddress(winner, 6)}
					</button>
				</div>
				<div class="winner-amount mono text-gold dim">
					+{formatTokenAmountFull(winnerPayout, DECIMALS)} $CATCOIN
				</div>
			{/if}

			<div class="breakdown">
				<div class="breakdown-row">
					<span>Winner (60%)</span>
					<span class="mono">{formatTokenAmountFull(winnerPayout, DECIMALS)}</span>
				</div>
				<div class="breakdown-row">
					<span>⏳ Held-time pool (up to 20%)</span>
					<span class="mono">{formatTokenAmountFull(poolCut, DECIMALS)}</span>
				</div>
				<div class="breakdown-row">
					<span>Next round seed (min 10%)</span>
					<span class="mono">{formatTokenAmountFull(seedCut, DECIMALS)}</span>
				</div>
				<div class="breakdown-row">
					<span>🔥 Burned (10%)</span>
					<span class="mono">{formatTokenAmountFull(burnCut, DECIMALS)}</span>
				</div>
				<div class="breakdown-row muted">
					<span>Total entries</span>
					<span class="mono">{totalEntries}</span>
				</div>
			</div>

			{#if userWon}
				<ShareCard
					{round}
					{winner}
					{winnerPayout}
					{totalEntries}
				/>
				{#if payoutPhase === 'processing'}
					<div class="payout-status processing" aria-live="polite">
						<span class="spinner" aria-hidden="true"></span>
						<div class="payout-text">
							<div class="payout-title">Processing payout...</div>
							<div class="payout-sub">The cranker is sending your $CATCOIN on-chain</div>
						</div>
					</div>
				{:else if payoutPhase === 'stuck'}
					<div class="payout-status stuck animate-fade-in" aria-live="polite">
						<span class="warn" aria-hidden="true">⚠</span>
						<div class="payout-text">
							<div class="payout-title">Settlement is taking longer than usual</div>
							<div class="payout-sub">
								The cranker may be offline. Your pot is safe on-chain and
								will pay out automatically once it comes back up.
							</div>
						</div>
					</div>
				{:else}
					<div class="payout-status confirmed animate-fade-in" aria-live="polite">
						<span class="check" aria-hidden="true">✓</span>
						<div class="payout-text">
							<div class="payout-title">Payout confirmed 🚀</div>
							<div class="payout-sub">Check your wallet. Your $CATCOIN just landed.</div>
						</div>
					</div>
				{/if}
				<button class="next-btn" onclick={onNext}>
					Close
				</button>
			{:else}
				<button class="next-btn retry" onclick={onNext}>
					Close
				</button>
			{/if}
		</div>
	</div>
{/if}

<style>
	.overlay {
		position: fixed;
		inset: 0;
		background: rgba(9, 9, 11, 0.85);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 250;
		backdrop-filter: blur(8px);
	}

	.end-card {
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius);
		padding: 32px;
		max-width: 400px;
		width: 90%;
		text-align: center;
	}

	.end-card.lost {
		border-color: rgba(248, 113, 113, 0.45);
		box-shadow: 0 0 40px rgba(248, 113, 113, 0.18);
	}

	.trophy.sad {
		animation: shake 0.6s ease-out;
		filter: grayscale(0.2);
	}

	.loser-line {
		font-size: 18px;
		font-weight: 600;
		color: var(--text-secondary);
		margin-bottom: 12px;
		font-style: italic;
	}

	.loser-sub {
		font-size: 13px;
		color: var(--text-muted);
		margin-bottom: 4px;
	}

	.winner-amount.dim {
		font-size: 20px;
		opacity: 0.55;
		margin-bottom: 24px;
	}

	.next-btn.retry {
		background: linear-gradient(135deg, #f87171, #dc2626);
		color: #fff;
	}

	@keyframes shake {
		0%, 100% { transform: translateX(0) rotate(0deg); }
		20% { transform: translateX(-8px) rotate(-6deg); }
		40% { transform: translateX(8px) rotate(6deg); }
		60% { transform: translateX(-6px) rotate(-4deg); }
		80% { transform: translateX(6px) rotate(4deg); }
	}

	.end-label {
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 2px;
		color: var(--text-muted);
		margin-bottom: 16px;
	}

	.trophy {
		font-size: 56px;
		margin-bottom: 12px;
		animation: pop 0.5s ease-out;
	}

	.winner-addr {
		display: inline-block;
		font-size: 16px;
		color: var(--text-secondary);
		margin-bottom: 4px;
		text-decoration: underline;
		text-decoration-color: rgba(255, 255, 255, 0.2);
		text-underline-offset: 3px;
	}

	.winner-addr:hover {
		color: var(--text-primary);
		text-decoration-color: currentColor;
	}

	.profile-btn {
		background: transparent;
		border: none;
		padding: 0;
		font: inherit;
		cursor: pointer;
		text-decoration: underline;
		text-decoration-color: rgba(255, 255, 255, 0.2);
		text-underline-offset: 3px;
	}
	.profile-btn:hover {
		filter: brightness(1.15);
		text-decoration-color: currentColor;
	}

	.end-card:focus {
		outline: none;
	}

	.end-card:focus-visible {
		outline: 2px solid var(--accent-cyan);
		outline-offset: 4px;
	}

	.winner-amount {
		font-size: 28px;
		font-weight: 700;
		margin-bottom: 24px;
	}

	.breakdown {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin-bottom: 24px;
	}

	.breakdown-row {
		display: flex;
		justify-content: space-between;
		font-size: 13px;
		color: var(--text-secondary);
	}

	.breakdown-row.muted {
		color: var(--text-muted);
		padding-top: 8px;
		border-top: 1px solid var(--surface-border);
	}

	.next-btn {
		width: 100%;
		padding: 14px;
		border-radius: var(--radius-sm);
		background: linear-gradient(135deg, var(--accent-gold), #f59e0b);
		color: #000;
		font-size: 16px;
		font-weight: 700;
	}

	.next-btn:hover {
		filter: brightness(1.1);
	}

	.payout-status {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 14px 16px;
		border-radius: var(--radius-sm);
		margin-bottom: 16px;
		text-align: left;
	}

	.payout-status.processing {
		background: rgba(103, 232, 249, 0.07);
		border: 1px solid rgba(103, 232, 249, 0.3);
	}

	.payout-status.confirmed {
		background: linear-gradient(135deg,
			rgba(74, 222, 128, 0.12),
			rgba(250, 204, 21, 0.12));
		border: 1px solid rgba(74, 222, 128, 0.45);
		box-shadow: 0 0 24px rgba(74, 222, 128, 0.18);
	}

	.payout-status.stuck {
		background: rgba(250, 204, 21, 0.07);
		border: 1px solid rgba(250, 204, 21, 0.35);
	}

	.warn {
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: rgba(250, 204, 21, 0.2);
		color: var(--accent-gold);
		font-size: 18px;
		font-weight: 900;
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}

	.payout-text {
		flex: 1;
		line-height: 1.3;
	}

	.payout-title {
		font-size: 14px;
		font-weight: 700;
		color: var(--text-primary);
	}

	.payout-status.confirmed .payout-title {
		color: var(--success-green);
	}

	.payout-sub {
		font-size: 11px;
		color: var(--text-muted);
		margin-top: 2px;
	}

	.spinner {
		width: 22px;
		height: 22px;
		border: 2px solid rgba(103, 232, 249, 0.3);
		border-top-color: var(--accent-cyan);
		border-radius: 50%;
		animation: spin 0.9s linear infinite;
		flex-shrink: 0;
	}

	.check {
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: var(--success-green);
		color: #000;
		font-weight: 900;
		font-size: 18px;
		display: grid;
		place-items: center;
		flex-shrink: 0;
		animation: pop 0.4s ease-out;
		box-shadow: 0 0 16px rgba(74, 222, 128, 0.5);
	}

	@keyframes spin {
		to { transform: rotate(360deg); }
	}
</style>
