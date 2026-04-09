<script lang="ts">
	import { TOKEN_MINT, TRADE_LINKS } from '$lib/solana/constants';
	import { truncateAddress } from '$lib/utils/format';

	let copied = $state(false);

	async function copyAddress() {
		await navigator.clipboard.writeText(TOKEN_MINT.toBase58());
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}
</script>

<div class="ca-container">
	<div class="ca-row">
		<button class="ca-copy" onclick={copyAddress}>
			<span class="mono ca-text">{truncateAddress(TOKEN_MINT.toBase58(), 6)}</span>
			<span class="ca-icon">{copied ? '✓ Copied' : 'Copy'}</span>
		</button>
	</div>
	<div class="trade-links">
		<a href={TRADE_LINKS.pumpfun} target="_blank" rel="noopener">Pump.fun</a>
		<span class="dot">·</span>
		<a href={TRADE_LINKS.axiom} target="_blank" rel="noopener">Axiom</a>
		<span class="dot">·</span>
		<a href={TRADE_LINKS.dexscreener} target="_blank" rel="noopener">DexScreener</a>
		<span class="dot">·</span>
		<a href={TRADE_LINKS.birdeye} target="_blank" rel="noopener">Birdeye</a>
	</div>
</div>

<style>
	.ca-container {
		text-align: center;
		padding: 0 24px 24px;
	}

	.ca-row {
		display: flex;
		justify-content: center;
		margin-bottom: 8px;
	}

	.ca-copy {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 6px 14px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
		color: var(--text-secondary);
		font-size: 13px;
		transition: all 0.2s;
	}

	.ca-copy:hover {
		border-color: var(--accent-cyan);
	}

	.ca-text {
		font-size: 13px;
	}

	.ca-icon {
		font-size: 11px;
		color: var(--accent-cyan);
	}

	.trade-links {
		display: flex;
		justify-content: center;
		gap: 6px;
		font-size: 12px;
	}

	.trade-links a {
		color: var(--text-muted);
		transition: color 0.2s;
	}

	.trade-links a:hover {
		color: var(--accent-cyan);
		text-decoration: none;
	}

	.dot {
		color: var(--surface-border);
	}
</style>
