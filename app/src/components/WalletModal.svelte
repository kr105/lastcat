<script lang="ts">
	import { walletModal, walletStore } from '$lib/stores/wallet';
	import { listGameWallets, onWalletsChange, type GameWallet } from '$lib/solana/wallets';

	let wallets = $state<GameWallet[]>(listGameWallets());
	$effect(() => onWalletsChange(() => { wallets = listGameWallets(); }));

	// On a normal mobile browser no wallet is injected; offer an explicit
	// (never automatic) bounce into Phantom's in-app browser.
	const isMobile = typeof navigator !== 'undefined'
		&& /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

	let dialogEl = $state<HTMLDivElement>();
	let restoreFocusTo: HTMLElement | null = null;
	$effect(() => {
		if (!$walletModal.open) return;
		restoreFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		queueMicrotask(() => dialogEl?.focus());
		return () => {
			restoreFocusTo?.focus();
			restoreFocusTo = null;
		};
	});

	function close() { walletStore.closeModal(); }
	function pick(w: GameWallet) { walletStore.select(w); }
	function focusable(): HTMLElement[] {
		if (!dialogEl) return [];
		return Array.from(dialogEl.querySelectorAll<HTMLElement>(
			'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
		)).filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);
	}
	function onKey(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			close();
			return;
		}
		if (e.key !== 'Tab') return;
		const items = focusable();
		if (items.length === 0) {
			e.preventDefault();
			dialogEl?.focus();
			return;
		}
		const first = items[0];
		const last = items[items.length - 1];
		const active = document.activeElement;
		if (!items.includes(active as HTMLElement)) {
			e.preventDefault();
			(e.shiftKey ? last : first).focus();
		} else if (e.shiftKey && active === first) {
			e.preventDefault();
			last.focus();
		} else if (!e.shiftKey && active === last) {
			e.preventDefault();
			first.focus();
		}
	}
</script>

{#if $walletModal.open}
<div class="scrim" role="presentation" onclick={close}>
	<div class="dialog" role="dialog" aria-modal="true" aria-label="Select wallet"
		tabindex="-1" bind:this={dialogEl} onclick={(e) => e.stopPropagation()} onkeydown={onKey}>
		<header class="head">
			<h2>Select wallet</h2>
			<button class="x" aria-label="Close" onclick={close}>&times;</button>
		</header>
		<ul class="list">
			{#each wallets as w (w.norm)}
				<li>
					<button class="row" onclick={() => pick(w)}>
						<img class="ico" src={w.icon} alt="" width="28" height="28" />
						<span class="name">{w.name}</span>
						<span class="tag">{w.installed ? 'detected' : 'install'}</span>
					</button>
				</li>
			{/each}
		</ul>
		{#if isMobile}
			<button class="phantom-link" onclick={() => walletStore.openInPhantom()}>
				On mobile? Open in Phantom
			</button>
		{/if}
		<p class="terms">By connecting your wallet, you agree to our
			<a href="/terms">Terms of Service</a> and <a href="/privacy">Privacy Policy</a>.</p>
	</div>
</div>
{/if}

<style>
	.scrim { position: fixed; inset: 0; z-index: 200; display: flex; align-items: center;
		justify-content: center; background: rgba(8, 6, 5, 0.7); backdrop-filter: blur(3px); padding: 16px; }
	.dialog { width: 100%; max-width: 380px; background: var(--surface);
		border: 1px solid var(--surface-border); border-radius: var(--radius);
		box-shadow: 0 24px 60px rgba(0,0,0,0.6); padding: 18px; outline: none; }
	.head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
	.head h2 { font-family: var(--font-display); font-weight: 800; font-size: 18px;
		letter-spacing: 1px; color: var(--bone, var(--text-primary)); }
	.x { background: none; color: var(--text-muted); font-size: 22px; line-height: 1; padding: 2px 6px; }
	.x:hover { color: var(--text-primary); }
	.list { list-style: none; display: flex; flex-direction: column; gap: 8px; padding: 0; }
	.row { width: 100%; display: flex; align-items: center; gap: 12px; padding: 12px 14px;
		background: rgba(255,255,255,0.03); border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm); text-align: left; transition: border-color .15s, background .15s; }
	.row:hover { border-color: var(--accent-gold); background: rgba(217,164,65,0.08); }
	.ico { border-radius: 7px; flex-shrink: 0; }
	.name { flex: 1; font-weight: 600; color: var(--text-primary); }
	.tag { font-size: 10px; letter-spacing: 1px; text-transform: uppercase; color: var(--text-muted); }
	.phantom-link { width: 100%; margin-top: 10px; padding: 11px 14px; background: none;
		border: 1px solid var(--surface-border); border-radius: var(--radius-sm);
		color: var(--accent-gold); font-weight: 600; font-size: 13px; text-align: center;
		cursor: pointer; transition: border-color .15s, background .15s; }
	.phantom-link:hover { border-color: var(--accent-gold); background: rgba(217,164,65,0.08); }
	.terms { margin-top: 14px; font-size: 11px; color: var(--text-muted); text-align: center; line-height: 1.5; }
	.terms a { color: var(--accent-gold); }
</style>
