<script lang="ts">
	import { recentFeed } from '$lib/stores/feed';
	import { entryCount } from '$lib/stores/game';
	import { publicKey } from '$lib/stores/wallet';
	import { truncateAddress, formatTimeAgo, formatTimerReset, formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';

	function isYou(playerAddr: string): boolean {
		return $publicKey?.toBase58() === playerAddr;
	}
</script>

<div class="feed-container">
	<div class="feed-header">
		<div class="feed-title">
			<span class="live-dot"></span>
			<span>LIVE FEED</span>
		</div>
		<span class="feed-count">{$entryCount} entries</span>
	</div>

	<div class="feed-list">
		{#each $recentFeed as entry, i (entry.txSignature)}
			<div
				class="feed-item"
				class:feed-you={isYou(entry.player)}
				class:animate-slide-in={i === 0}
			>
				<div class="feed-left">
					<span class="feed-icon">{entry.entryCount === $entryCount ? '👑' : '🐱'}</span>
					<span class="feed-addr mono">{truncateAddress(entry.player)}</span>
				</div>
				<div class="feed-right">
					<span class="feed-reset mono">{formatTimerReset(entry.timerReset)}</span>
					<span class="feed-time">{formatTimeAgo(entry.timestamp)}</span>
				</div>
			</div>
		{/each}

		{#if $recentFeed.length === 0}
			<div class="feed-empty">No entries yet this round.</div>
		{/if}
	</div>
</div>

<style>
	.feed-container {
		max-width: 560px;
		margin: 0 auto 24px;
		padding: 0 24px;
	}

	.feed-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 12px;
	}

	.feed-title {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 1px;
		color: var(--text-muted);
	}

	.live-dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--success-green);
		animation: pulse 2s ease-in-out infinite;
	}

	.feed-count {
		font-size: 12px;
		color: var(--text-muted);
		font-family: var(--font-mono);
	}

	.feed-list {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.feed-item {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 10px 14px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
		transition: background 0.2s;
	}

	.feed-you {
		border-color: var(--accent-gold);
		background: rgba(250, 204, 21, 0.05);
	}

	.feed-left {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.feed-icon {
		font-size: 14px;
	}

	.feed-addr {
		font-size: 13px;
		color: var(--text-secondary);
	}

	.feed-right {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.feed-reset {
		font-size: 12px;
		color: var(--accent-cyan);
	}

	.feed-time {
		font-size: 11px;
		color: var(--text-muted);
		min-width: 52px;
		text-align: right;
	}

	.feed-empty {
		text-align: center;
		padding: 24px;
		color: var(--text-muted);
		font-size: 14px;
	}
</style>
