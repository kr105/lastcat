<script lang="ts">
	import { isConnected } from '$lib/stores/wallet';
</script>

{#if !$isConnected}
	<div class="notice">
		<span class="notice-icon">🔒</span>
		<span>Your wallet is safe. Connecting only lets you approve transactions. We never access your funds without your explicit signature.</span>
	</div>
{/if}

<style>
	.notice {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		max-width: 560px;
		margin: 0 auto 24px;
		padding: 14px 18px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
		font-size: 13px;
		color: var(--text-muted);
		line-height: 1.5;
	}

	.notice-icon {
		flex-shrink: 0;
		font-size: 16px;
	}
</style>
