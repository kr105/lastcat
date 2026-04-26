<script lang="ts">
	import { TOKEN_MINT, TRADE_LINKS } from '$lib/solana/constants';
	import { truncateAddress } from '$lib/utils/format';
	import { track } from '$lib/analytics/events';

	let copied = $state(false);

	async function copyAddress() {
		await navigator.clipboard.writeText(TOKEN_MINT.toBase58());
		track('contract_address_copied');
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}
</script>

<div class="ca-container">
	<div class="ca-row">
		<button
			class="ca-copy"
			onclick={copyAddress}
			title="Click to copy the full $CATCOIN mint address"
		>
			<img src="/catlogo.jpg?v=2" alt="" class="ca-logo" />
			<span class="ca-body">
				<span class="ca-label">$CATCOIN · Solana token address</span>
				<span class="mono ca-text">{truncateAddress(TOKEN_MINT.toBase58(), 6)}</span>
			</span>
			<span class="ca-icon">{copied ? '✓ Copied' : 'Copy'}</span>
		</button>
	</div>
	<div class="trade-links">
		<a
			href={TRADE_LINKS.pumpfun}
			target="_blank"
			rel="noopener"
			title="Pump.fun"
			aria-label="Trade on Pump.fun"
			onclick={() => track('trade_link_click', { platform: 'pumpfun' })}
		>
			<img src="/icons/trade/pumpfun.png" alt="Pump.fun" class="trade-icon" />
			<span class="trade-name">Pump.fun</span>
		</a>
		<a
			href={TRADE_LINKS.axiom}
			target="_blank"
			rel="noopener"
			title="Axiom"
			aria-label="Trade on Axiom"
			onclick={() => track('trade_link_click', { platform: 'axiom' })}
		>
			<img src="/icons/trade/axiom.ico" alt="Axiom" class="trade-icon" />
			<span class="trade-name">Axiom</span>
		</a>
		<a
			href={TRADE_LINKS.dexscreener}
			target="_blank"
			rel="noopener"
			title="DexScreener"
			aria-label="View on DexScreener"
			onclick={() => track('trade_link_click', { platform: 'dexscreener' })}
		>
			<img src="/icons/trade/dexscreener.png" alt="DexScreener" class="trade-icon invert-on-dark" />
			<span class="trade-name">DexScreener</span>
		</a>
		<a
			href={TRADE_LINKS.birdeye}
			target="_blank"
			rel="noopener"
			title="Birdeye"
			aria-label="View on Birdeye"
			onclick={() => track('trade_link_click', { platform: 'birdeye' })}
		>
			<img src="/icons/trade/birdeye.ico" alt="Birdeye" class="trade-icon" />
			<span class="trade-name">Birdeye</span>
		</a>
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
		gap: 12px;
		padding: 10px 16px 10px 12px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius);
		color: var(--text-secondary);
		transition: all 0.2s;
		cursor: pointer;
	}

	.ca-copy:hover {
		border-color: var(--accent-gold, #facc15);
		transform: translateY(-1px);
	}

	.ca-logo {
		width: 32px;
		height: 32px;
		border-radius: 50%;
		object-fit: cover;
		flex-shrink: 0;
		box-shadow: 0 0 12px rgba(250, 204, 21, 0.25);
	}

	.ca-body {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 2px;
		text-align: left;
	}

	.ca-label {
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 1.2px;
		text-transform: uppercase;
		color: var(--text-muted);
		font-family: var(--font-mono);
	}

	.ca-text {
		font-size: 14px;
		font-weight: 600;
		color: var(--text-primary);
		letter-spacing: 0.3px;
	}

	.ca-icon {
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.5px;
		color: var(--accent-cyan);
		padding-left: 4px;
		border-left: 1px solid var(--surface-border);
		margin-left: 4px;
		padding-left: 12px;
	}

	@media (max-width: 420px) {
		.ca-copy {
			padding: 8px 12px 8px 10px;
			gap: 10px;
		}
		.ca-logo {
			width: 28px;
			height: 28px;
		}
		.ca-label {
			font-size: 9px;
		}
		.ca-text {
			font-size: 12px;
		}
	}

	.trade-links {
		display: flex;
		justify-content: center;
		align-items: center;
		gap: 12px;
		flex-wrap: wrap;
	}

	.trade-links a {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 12px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
		color: var(--text-secondary);
		font-size: 12px;
		font-weight: 600;
		transition: all 0.2s;
	}

	.trade-links a:hover {
		border-color: var(--accent-cyan);
		color: var(--accent-cyan);
		text-decoration: none;
		transform: translateY(-1px);
	}

	.trade-icon {
		width: 18px;
		height: 18px;
		border-radius: 4px;
		object-fit: cover;
	}

	/* DexScreener's official logo is a white wordmark on transparent,
	   which disappears on dark backgrounds. No invert needed when the
	   source is already white, but keeping the class in case the asset
	   changes. */
	.trade-icon.invert-on-dark {
		background: transparent;
	}

	.trade-name {
		letter-spacing: 0.2px;
	}

	@media (max-width: 420px) {
		.trade-links {
			gap: 8px;
		}
		.trade-links a {
			padding: 5px 10px;
			font-size: 11px;
		}
		.trade-icon {
			width: 16px;
			height: 16px;
		}
	}
</style>
