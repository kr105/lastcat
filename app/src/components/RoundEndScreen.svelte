<script lang="ts">
	import { truncateAddress, formatTokenAmountFull, solscanAddress } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';

	let {
		visible = false,
		winner = '',
		winnerPayout = 0,
		burnedAmount = 0,
		seedCut = 0,
		totalEntries = 0,
		roundNumber = 0,
		userWon = false,
		onNext = () => {},
	} = $props();

	const loserLines = [
		'So close, yet so far...',
		'The cat slipped through your paws.',
		'Almost had it. Almost.',
		'Better luck next round, hooman.',
		'A wild cat outlasted you.',
		'You blinked. They pounced.',
	];
	let randomLoserLine = $derived(
		loserLines[Math.floor(Math.random() * loserLines.length)]
	);

	let dialogEl: HTMLDivElement | undefined = $state();
	let lastFocused: Element | null = null;

	$effect(() => {
		if (visible) {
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
				<a
					class="winner-addr mono"
					href={solscanAddress(winner)}
					target="_blank"
					rel="noopener noreferrer"
					title="View winner on Solscan"
				>
					{truncateAddress(winner, 6)} ↗
				</a>
				<div class="winner-amount mono text-gold">
					{formatTokenAmountFull(winnerPayout, DECIMALS)} $CAT
				</div>
			{:else}
				<div class="loser-line">{randomLoserLine}</div>
				<div class="loser-sub mono">
					Winner:
					<a
						class="text-gold"
						href={solscanAddress(winner)}
						target="_blank"
						rel="noopener noreferrer"
						title="View winner on Solscan"
					>
						{truncateAddress(winner, 6)} ↗
					</a>
				</div>
				<div class="winner-amount mono text-gold dim">
					+{formatTokenAmountFull(winnerPayout, DECIMALS)} $CAT
				</div>
			{/if}

			<div class="breakdown">
				<div class="breakdown-row">
					<span>Winner (90%)</span>
					<span class="mono">{formatTokenAmountFull(winnerPayout, DECIMALS)}</span>
				</div>
				<div class="breakdown-row text-red">
					<span>Burned (5%) 🔥</span>
					<span class="mono">{formatTokenAmountFull(burnedAmount, DECIMALS)}</span>
				</div>
				<div class="breakdown-row">
					<span>Next round seed (5%)</span>
					<span class="mono">{formatTokenAmountFull(seedCut, DECIMALS)}</span>
				</div>
				<div class="breakdown-row muted">
					<span>Total entries</span>
					<span class="mono">{totalEntries}</span>
				</div>
			</div>

			<button class="next-btn" class:retry={!userWon} onclick={onNext}>
				{userWon ? 'Claim & Next Round →' : 'Try Again →'}
			</button>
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
</style>
