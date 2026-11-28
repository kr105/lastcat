<script lang="ts">
	import { truncateAddress, formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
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

	// RoundWon has no pool field: the pool paid out is what remains of
	// finalPot after the winner, seed and burn cuts.
	let poolCut = $derived(Math.max(0, finalPot - winnerPayout - seedCut - burnCut));

	const loserLines = [
		'So close, yet so far...',
		'The cat slipped through your paws.',
		'Almost had it. Almost.',
		'Better luck next round, hooman.',
		'A wild cat outlasted you.',
		'You blinked. They pounced.',
	];
	// Re-rolled each time the modal opens.
	let randomLoserLine = $state(loserLines[0]);

	let dialogEl: HTMLDivElement | undefined = $state();
	let lastFocused: Element | null = null;

	$effect(() => {
		if (visible) {
			randomLoserLine = loserLines[Math.floor(Math.random() * loserLines.length)];
			lastFocused = document.activeElement;
			// Focus the dialog after mount so screen readers announce it.
			queueMicrotask(() => dialogEl?.focus());
		} else if (lastFocused instanceof HTMLElement) {
			lastFocused.focus();
			lastFocused = null;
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
				<!-- The modal opens from the RoundWon event, which claim_pot emits
				     after the payout transfer, so the payout has already landed. -->
				<div class="payout-status confirmed animate-fade-in" aria-live="polite">
					<span class="check" aria-hidden="true">✓</span>
					<div class="payout-text">
						<div class="payout-title">Payout confirmed 🚀</div>
						<div class="payout-sub">Check your wallet. Your $CATCOIN just landed.</div>
					</div>
				</div>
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

	.payout-status.confirmed {
		background: linear-gradient(135deg,
			rgba(74, 222, 128, 0.12),
			rgba(250, 204, 21, 0.12));
		border: 1px solid rgba(74, 222, 128, 0.45);
		box-shadow: 0 0 24px rgba(74, 222, 128, 0.18);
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
</style>
