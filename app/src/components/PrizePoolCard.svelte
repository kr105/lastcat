<script lang="ts">
	import { potAmount, winnerAmount, seedAmount, lastBuyer, isActive, deadline } from '$lib/stores/game';
	import { secondsLeft } from '$lib/stores/clock';
	import { publicKey } from '$lib/stores/wallet';
	import { formatTokenAmountFull, truncateAddress } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
	import { PublicKey } from '@solana/web3.js';

	// "Visible" here means the round is active — either ticking down or
	// waiting for the first entry (`deadline === 0`). The waiting case
	// used to be hidden, which left the page blank between rounds.
	let roundLive = $derived($isActive && ($deadline === 0 || $secondsLeft > 0));

	let isLeader = $derived(
		$publicKey && $lastBuyer && !$lastBuyer.equals(PublicKey.default)
			? $publicKey.equals($lastBuyer)
			: false
	);

	let leaderDisplay = $derived(
		$lastBuyer && !$lastBuyer.equals(PublicKey.default)
			? truncateAddress($lastBuyer.toBase58())
			: 'None yet'
	);
</script>

{#if roundLive}
<div class="pool-card">
	<div class="shimmer-overlay"></div>

	<div class="pool-content">
		<div class="pool-left">
			<div class="pool-label">PRIZE POOL</div>
			<div class="pool-amount mono">
				{formatTokenAmountFull($potAmount, DECIMALS)}
			</div>
			<div class="pool-token">$CATCOIN</div>
		</div>

		<div class="pool-divider"></div>

		<div class="pool-right">
			<div class="pool-label">WINNER GETS</div>
			<div class="pool-amount mono text-gold">
				{formatTokenAmountFull($winnerAmount, DECIMALS)}
			</div>
			<div class="pool-pct">90%</div>
		</div>
	</div>

	<div class="leader-row">
		{#if isLeader}
			<span class="leader-crown">👑</span>
			<span class="leader-you">YOU ARE THE LAST CAT</span>
		{:else}
			<span class="leader-crown">👑</span>
			<span class="leader-addr mono">{leaderDisplay}</span>
		{/if}
	</div>

	{#if $seedAmount > 0}
		<div class="seed-preview">
			Next round seed: <span class="mono">{formatTokenAmountFull($seedAmount, DECIMALS)}</span> $CATCOIN
		</div>
	{/if}
</div>
{/if}

<style>
	.pool-card {
		position: relative;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius);
		padding: 24px;
		margin: 0 24px 24px;
		max-width: 560px;
		margin-left: auto;
		margin-right: auto;
		overflow: hidden;
	}

	.shimmer-overlay {
		position: absolute;
		inset: 0;
		background: linear-gradient(
			90deg,
			transparent 0%,
			rgba(250, 204, 21, 0.03) 50%,
			transparent 100%
		);
		background-size: 200% 100%;
		animation: shimmer 3s linear infinite;
		pointer-events: none;
	}

	.pool-content {
		display: flex;
		justify-content: space-between;
		align-items: center;
		position: relative;
		z-index: 1;
	}

	.pool-left, .pool-right {
		flex: 1;
	}

	.pool-right {
		text-align: right;
	}

	.pool-divider {
		width: 1px;
		height: 48px;
		background: var(--surface-border);
		margin: 0 20px;
	}

	.pool-label {
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 1px;
		color: var(--text-muted);
		margin-bottom: 4px;
	}

	.pool-amount {
		font-size: 28px;
		font-weight: 700;
		color: var(--text-primary);
		line-height: 1.1;
	}

	.pool-token {
		font-size: 13px;
		color: var(--text-muted);
		margin-top: 2px;
	}

	.pool-pct {
		font-size: 13px;
		color: var(--accent-gold);
		margin-top: 2px;
	}

	.leader-row {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		margin-top: 16px;
		padding-top: 16px;
		border-top: 1px solid var(--surface-border);
		position: relative;
		z-index: 1;
	}

	.leader-crown {
		font-size: 18px;
	}

	.leader-you {
		font-size: 14px;
		font-weight: 700;
		color: var(--accent-gold);
		letter-spacing: 0.5px;
	}

	.leader-addr {
		font-size: 13px;
		color: var(--text-secondary);
	}

	.seed-preview {
		text-align: center;
		font-size: 12px;
		color: var(--text-muted);
		margin-top: 12px;
		position: relative;
		z-index: 1;
	}

	@media (max-width: 640px) {
		.pool-amount {
			font-size: 22px;
		}
		.pool-card {
			margin: 0 16px 16px;
		}
	}
</style>
