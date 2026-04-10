<script lang="ts">
	import { walletStore, isConnected, isBooting, publicKey } from '$lib/stores/wallet';
	import { round, entryCount } from '$lib/stores/game';
	import { toastStore } from '$lib/stores/toast';

	let menuOpen = $state(false);
	let copied = $state(false);
	let menuEl: HTMLDivElement | undefined = $state();

	function handleConnect() {
		walletStore.connect();
	}

	function handleDisconnect() {
		menuOpen = false;
		walletStore.disconnect();
	}

	async function handleCopyAddress() {
		const pk = $publicKey;
		if (!pk) return;
		try {
			await navigator.clipboard.writeText(pk.toBase58());
			copied = true;
			setTimeout(() => {
				copied = false;
			}, 1500);
		} catch (err) {
			toastStore.show({
				type: 'error',
				text: err instanceof Error ? err.message : 'Copy failed',
			});
		}
	}

	function toggleMenu() {
		menuOpen = !menuOpen;
	}

	// Close the dropdown on outside click. Attached to the document
	// only while the menu is open to keep idle overhead at zero.
	function onDocumentClick(ev: MouseEvent) {
		if (!menuOpen) return;
		const target = ev.target as Node | null;
		if (menuEl && target && !menuEl.contains(target)) {
			menuOpen = false;
		}
	}

	function onKeyDown(ev: KeyboardEvent) {
		if (ev.key === 'Escape' && menuOpen) {
			menuOpen = false;
		}
	}

	// Attach document listeners only while the menu is open; the $effect
	// cleanup fires both when menuOpen flips back to false AND when the
	// component unmounts, so no separate onDestroy hook is needed.
	$effect(() => {
		if (!menuOpen) return;
		document.addEventListener('click', onDocumentClick);
		document.addEventListener('keydown', onKeyDown);
		return () => {
			document.removeEventListener('click', onDocumentClick);
			document.removeEventListener('keydown', onKeyDown);
		};
	});

	function shareOnX() {
		const text = encodeURIComponent(
			`The Last Cat Standing game is live! Round #${$round} with ${$entryCount} entries. Can you be the last one standing? 🐱👑`
		);
		window.open(`https://x.com/intent/tweet?text=${text}`, '_blank');
	}
</script>

<nav class="navbar">
	<div class="navbar-left">
		<a class="logo-container" href="/">
			<img
				src="/catlogo.jpg"
				alt=""
				class="logo"
				onerror={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')}
			/>
			<span class="logo-text">Last Cat Standing</span>
		</a>
	</div>

	<div class="navbar-right">
		{#if $isConnected}
			<button class="btn-share" onclick={shareOnX}>
				Share
			</button>
		{/if}

		{#if $isBooting}
			<!--
				First-paint state: we don't yet know whether Phantom will
				silently reconnect. Show a disabled spinner placeholder so
				the navbar doesn't flash "Connect Wallet" and then jump to
				the logged-in pill a moment later.
			-->
			<div class="btn-wallet booting" aria-label="Checking wallet…">
				<span class="spinner"></span>
			</div>
		{:else if $isConnected}
			<div class="wallet-menu" bind:this={menuEl}>
				<button
					class="btn-wallet connected"
					onclick={toggleMenu}
					aria-haspopup="menu"
					aria-expanded={menuOpen}
				>
					{$walletStore.displayAddress}
					<span class="chevron" class:open={menuOpen}>▾</span>
				</button>
				{#if menuOpen}
					<div class="wallet-dropdown" role="menu">
						<button
							class="dropdown-item"
							role="menuitem"
							onclick={handleCopyAddress}
						>
							{copied ? 'Copied!' : 'Copy address'}
						</button>
						<button
							class="dropdown-item danger"
							role="menuitem"
							onclick={handleDisconnect}
						>
							Disconnect
						</button>
					</div>
				{/if}
			</div>
		{:else}
			<button class="btn-wallet" onclick={handleConnect} disabled={$walletStore.connecting}>
				{#if $walletStore.connecting}
					<span class="spinner dark"></span>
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
		text-decoration: none;
		color: inherit;
	}

	.logo-container:hover {
		text-decoration: none;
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
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}

	.chevron {
		font-size: 10px;
		opacity: 0.6;
		transition: transform 0.2s;
	}

	.chevron.open {
		transform: rotate(180deg);
	}

	.wallet-menu {
		position: relative;
	}

	.wallet-dropdown {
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

	.dropdown-item {
		background: transparent;
		border: none;
		padding: 9px 12px;
		border-radius: calc(var(--radius-sm) - 2px);
		text-align: left;
		color: var(--text-primary);
		font-size: 13px;
		cursor: pointer;
		font-family: inherit;
		transition: background 0.15s;
	}

	.dropdown-item:hover {
		background: rgba(255, 255, 255, 0.06);
	}

	.dropdown-item.danger {
		color: var(--critical-red, #ef4444);
	}

	.dropdown-item.danger:hover {
		background: rgba(239, 68, 68, 0.08);
	}

	.btn-wallet.booting {
		background: var(--surface);
		border: 1px solid var(--surface-border);
		color: var(--text-muted);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 44px;
		cursor: default;
	}

	.btn-wallet:disabled {
		cursor: wait;
		opacity: 0.8;
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}

	.spinner {
		display: inline-block;
		width: 14px;
		height: 14px;
		border: 2px solid currentColor;
		border-top-color: transparent;
		border-radius: 50%;
		animation: spin 0.85s linear infinite;
	}

	.spinner.dark {
		color: #000;
	}

	@keyframes spin {
		to { transform: rotate(360deg); }
	}

	@media (max-width: 640px) {
		.navbar {
			padding: 12px 16px;
		}
		.logo-text {
			font-size: 15px;
		}
	}
</style>
