<script lang="ts">
	import { truncateAddress, formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';

	let {
		visible = false,
		winner = '',
		winnerPayout = 0,
		burnedAmount = 0,
		seedCut = 0,
		totalEntries = 0,
		roundNumber = 0,
		onNext = () => {},
	} = $props();
</script>

{#if visible}
	<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
	<div class="overlay" role="presentation" onclick={onNext}>
		<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
		<div class="end-card animate-scale-in" role="dialog" onclick={(e) => e.stopPropagation()}>
			<div class="end-label">ROUND OVER</div>

			<div class="trophy">🏆</div>

			<div class="winner-addr mono">{truncateAddress(winner, 6)}</div>
			<div class="winner-amount mono text-gold">
				{formatTokenAmountFull(winnerPayout, DECIMALS)} $CAT
			</div>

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

			<button class="next-btn" onclick={onNext}>
				Next Round →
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
		font-size: 16px;
		color: var(--text-secondary);
		margin-bottom: 4px;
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
