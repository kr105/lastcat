<script lang="ts">
	import { walletModal, walletStore } from '$lib/stores/wallet';
	import { listGameWallets, onWalletsChange, type GameWallet } from '$lib/solana/wallets';

	let wallets = $state<GameWallet[]>(listGameWallets());
	$effect(() => onWalletsChange(() => { wallets = listGameWallets(); }));

	let dialogEl = $state<HTMLDivElement>();
	$effect(() => { if ($walletModal.open) dialogEl?.focus(); });

	function close() { walletStore.closeModal(); }
	function pick(w: GameWallet) { walletStore.select(w); }
	function onKey(e: KeyboardEvent) { if (e.key === 'Escape') close(); }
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
	.terms { margin-top: 14px; font-size: 11px; color: var(--text-muted); text-align: center; line-height: 1.5; }
	.terms a { color: var(--accent-gold); }
</style>
