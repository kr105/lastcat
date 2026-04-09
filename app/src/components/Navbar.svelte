<script lang="ts">
	import { walletStore, isConnected } from '$lib/stores/wallet';
	import { round, entryCount } from '$lib/stores/game';
	import { truncateAddress } from '$lib/utils/format';

	function handleConnect() {
		walletStore.connect();
	}

	function handleDisconnect() {
		walletStore.disconnect();
	}

	function shareOnX() {
		const text = encodeURIComponent(
			`The Last Cat Standing game is live! Round #${$round} with ${$entryCount} entries. Can you be the last one standing? 🐱👑`
		);
		window.open(`https://x.com/intent/tweet?text=${text}`, '_blank');
	}
</script>

<nav class="navbar">
	<div class="navbar-left">
		<div class="logo-container">
			<img src="/catlogo.jpg" alt="" class="logo" onerror={(e) => { e.currentTarget.style.display = 'none'; }} />
			<span class="logo-text">Last Cat Standing</span>
		</div>
		{#if $round > 0}
			<div class="round-info">
				<span class="round-label">Round</span>
				<span class="round-number">#{$round}</span>
				<span class="round-sep">·</span>
				<span class="round-count">{$entryCount}</span>
				<span class="round-label">players</span>
			</div>
		{/if}
	</div>

	<div class="navbar-right">
		{#if $isConnected}
			<button class="btn-share" onclick={shareOnX}>
				Share
			</button>
		{/if}

		{#if $isConnected}
			<button class="btn-wallet connected" onclick={handleDisconnect}>
				{$walletStore.displayAddress}
			</button>
		{:else}
			<button class="btn-wallet" onclick={handleConnect}>
				{#if $walletStore.connecting}
					Connecting...
				{:else}
					Connect Wallet
				{/if}
			</button>
		{/if}
	</div>
</nav>

<style>
	.navbar {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 16px 24px;
		border-bottom: 1px solid var(--surface-border);
		background: var(--bg);
		position: sticky;
		top: 0;
		z-index: 100;
	}

	.navbar-left {
		display: flex;
		align-items: center;
		gap: 16px;
	}

	.logo-container {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.logo {
		width: 36px;
		height: 36px;
		border-radius: 50%;
		background: linear-gradient(135deg, var(--accent-gold), #f59e0b);
	}

	.logo-text {
		font-weight: 700;
		font-size: 18px;
		color: var(--text-primary);
	}

	.round-info {
		display: inline-flex;
		align-items: center;
		gap: 10px;
		padding: 9px 18px;
		font-size: 16px;
		font-family: var(--font-mono);
		color: var(--text-primary);
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: 999px;
		letter-spacing: 0.3px;
	}

	.round-label {
		color: var(--text-secondary);
		text-transform: uppercase;
		font-size: 13px;
		font-weight: 600;
		letter-spacing: 0.8px;
	}

	.round-number {
		color: var(--accent-gold);
		font-weight: 700;
		font-size: 17px;
	}

	.round-count {
		color: var(--accent-cyan);
		font-weight: 700;
		font-size: 17px;
	}

	.round-sep {
		color: var(--text-muted);
		font-size: 14px;
	}

	.navbar-right {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.btn-share {
		padding: 8px 16px;
		border-radius: var(--radius-sm);
		background: transparent;
		border: 1px solid var(--surface-border);
		color: var(--text-secondary);
		font-size: 13px;
		font-weight: 500;
		transition: all 0.2s;
	}

	.btn-share:hover {
		border-color: var(--accent-cyan);
		color: var(--accent-cyan);
	}

	.btn-wallet {
		padding: 8px 20px;
		border-radius: var(--radius-sm);
		background: linear-gradient(135deg, var(--accent-gold), #f59e0b);
		color: #000;
		font-size: 14px;
		font-weight: 600;
		transition: all 0.2s;
	}

	.btn-wallet:hover {
		filter: brightness(1.1);
	}

	.btn-wallet.connected {
		background: var(--surface);
		border: 1px solid var(--surface-border);
		color: var(--text-primary);
		font-family: var(--font-mono);
		font-size: 13px;
	}

	@media (max-width: 640px) {
		.navbar {
			padding: 12px 16px;
		}
		.round-info {
			display: none;
		}
		.logo-text {
			font-size: 15px;
		}
	}
</style>
