<script lang="ts">
	import { walletStore, isConnected, isBooting, publicKey } from '$lib/stores/wallet';
	import { round, entryCount } from '$lib/stores/game';
	import { track } from '$lib/analytics/events';
	import { toastStore } from '$lib/stores/toast';

	let menuOpen = $state(false);
	let menuEl = $state<HTMLDivElement | undefined>(undefined);

	function handleConnect() {
		track('wallet_connect_click', { from: 'arena_top_strip' });
		walletStore.connect();
	}

	function handleDisconnect() {
		track('wallet_disconnect');
		menuOpen = false;
		walletStore.disconnect();
	}

	async function handleCopyAddress() {
		const pk = $publicKey;
		if (!pk) return;
		try {
			await navigator.clipboard.writeText(pk.toBase58());
			track('wallet_address_copied');
			toastStore.show({ type: 'success', text: 'Address copied', duration: 1500 });
		} catch (err) {
			toastStore.show({
				type: 'error',
				text: err instanceof Error ? err.message : 'Copy failed',
			});
		}
	}

	$effect(() => {
		if (!menuOpen) return;
		function onDocClick(ev: MouseEvent) {
			const t = ev.target as Node | null;
			if (menuEl && t && !menuEl.contains(t)) menuOpen = false;
		}
		function onKey(ev: KeyboardEvent) {
			if (ev.key === 'Escape') menuOpen = false;
		}
		document.addEventListener('click', onDocClick);
		document.addEventListener('keydown', onKey);
		return () => {
			document.removeEventListener('click', onDocClick);
			document.removeEventListener('keydown', onKey);
		};
	});
</script>

<div class="strip">
	<div class="round-pill mono">
		<span class="round-label">R#</span><span class="round-num">{$round}</span>
		<span class="sep">·</span>
		<span class="entries">{$entryCount} {$entryCount === 1 ? 'entry' : 'entries'}</span>
	</div>

	<a class="wordmark" href="/" aria-label="Last Cat Standing, home">
		<span class="wm-mark" aria-hidden="true">⚔</span>
		<span class="wm-text">Last Cat Standing</span>
	</a>

	<div class="wallet-slot" bind:this={menuEl}>
		{#if $isBooting}
			<div class="wallet-btn booting"><span class="spinner"></span></div>
		{:else if $isConnected}
			<button class="wallet-btn connected" onclick={() => (menuOpen = !menuOpen)} aria-haspopup="menu" aria-expanded={menuOpen}>
				{$walletStore.displayAddress}
				<span class="chev" class:open={menuOpen}>▾</span>
			</button>
			{#if menuOpen}
				<div class="dropdown" role="menu">
					<button class="dd-item" role="menuitem" onclick={handleCopyAddress}>Copy address</button>
					<button class="dd-item danger" role="menuitem" onclick={handleDisconnect}>Disconnect</button>
				</div>
			{/if}
		{:else}
			<button class="wallet-btn cta" onclick={handleConnect} disabled={$walletStore.connecting}>
				{#if $walletStore.connecting}<span class="spinner dark"></span>Connecting...{:else}Connect{/if}
			</button>
		{/if}
	</div>
</div>

<style>
	.strip {
		width: 100%;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		position: relative;
	}

	/* The crest: engraved imperial wordmark, dead-centre in the strip,
	   regardless of the side pills' widths. */
	.wordmark {
		position: absolute;
		left: 50%;
		top: 50%;
		transform: translate(-50%, -50%);
		display: inline-flex;
		align-items: center;
		gap: 9px;
		font-family: var(--font-display);
		font-weight: 800;
		font-size: 15px;
		letter-spacing: 3px;
		text-transform: uppercase;
		color: var(--accent-gold);
		text-shadow: 0 1px 0 var(--gold-deep);
		white-space: nowrap;
		text-decoration: none;
	}
	.wordmark:hover { filter: brightness(1.12); text-decoration: none; }
	.wm-mark {
		font-size: 13px;
		color: var(--text-secondary);
		transform: translateY(-1px);
	}
	@media (max-width: 680px) {
		.wordmark { display: none; }
	}
	.round-pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 12px;
		border-radius: 999px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 1px;
	}
	.round-label { color: var(--text-muted); }
	.round-num { color: var(--accent-gold); }
	.sep { color: var(--text-muted); opacity: 0.5; }
	.entries { color: var(--text-secondary); font-weight: 500; letter-spacing: 0.4px; text-transform: none; }

	.wallet-slot { position: relative; }
	.wallet-btn {
		padding: 7px 14px;
		border-radius: var(--radius-sm);
		font-size: 13px;
		font-weight: 600;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		transition: filter 0.15s, border-color 0.15s;
	}
	.wallet-btn.cta {
		background: linear-gradient(135deg, var(--accent-gold), #f59e0b);
		color: #000;
	}
	.wallet-btn.connected {
		background: var(--surface);
		border: 1px solid var(--surface-border);
		color: var(--text-primary);
		font-family: var(--font-mono);
	}
	.wallet-btn.booting {
		background: var(--surface);
		border: 1px solid var(--surface-border);
		min-width: 44px;
		justify-content: center;
		cursor: default;
	}
	.wallet-btn:hover:not(:disabled) { filter: brightness(1.1); }
	.chev { font-size: 10px; opacity: 0.6; transition: transform 0.2s; }
	.chev.open { transform: rotate(180deg); }

	.dropdown {
		position: absolute;
		top: calc(100% + 8px);
		right: 0;
		min-width: 180px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
		padding: 6px;
		box-shadow: 0 12px 24px rgba(0, 0, 0, 0.35);
		z-index: 120;
		display: flex;
		flex-direction: column;
	}
	.dd-item {
		background: transparent;
		border: none;
		padding: 9px 12px;
		border-radius: calc(var(--radius-sm) - 2px);
		text-align: left;
		color: var(--text-primary);
		font-size: 13px;
		cursor: pointer;
		font-family: inherit;
	}
	.dd-item:hover { background: rgba(255, 255, 255, 0.06); }
	.dd-item.danger { color: var(--critical-red); }
	.dd-item.danger:hover { background: rgba(239, 68, 68, 0.08); }

	.spinner {
		display: inline-block;
		width: 12px; height: 12px;
		border: 2px solid currentColor;
		border-top-color: transparent;
		border-radius: 50%;
		animation: arena-spin 0.85s linear infinite;
	}
	.spinner.dark { color: #000; }
	@keyframes arena-spin { to { transform: rotate(360deg); } }
</style>
