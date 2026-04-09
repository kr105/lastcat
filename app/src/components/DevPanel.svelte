<script lang="ts">
	import { PublicKey } from '@solana/web3.js';
	import { walletStore } from '$lib/stores/wallet';
	import { gameStore } from '$lib/stores/game';

	let {
		onResetModal = () => {},
		onClearWitness = () => {},
	}: {
		onResetModal?: () => void;
		onClearWitness?: () => void;
	} = $props();

	const OTHER_PK = new PublicKey('7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV');

	let collapsed = $state(false);

	async function ensureMockWallet() {
		(window as unknown as { __MOCK_WALLET__: boolean }).__MOCK_WALLET__ = true;
		if (!get(walletStore).connected) {
			await walletStore.connect();
		}
	}

	// Tiny inline get() to avoid importing from svelte/store just for this.
	function get<T>(store: { subscribe: (fn: (v: T) => void) => () => void }): T {
		let v!: T;
		const unsub = store.subscribe((x) => (v = x));
		unsub();
		return v;
	}

	function nowSec() {
		return Math.floor(Date.now() / 1000);
	}

	async function winLive() {
		onResetModal();
		await ensureMockWallet();
		// $effect in +page.svelte will set lastBuyer = mock pubkey.
		gameStore.setDeadline(nowSec() + 8);
	}

	async function loseLive() {
		onResetModal();
		await ensureMockWallet();
		// Override: someone else is the lastBuyer.
		gameStore.setLastBuyer(OTHER_PK);
		gameStore.setDeadline(nowSec() + 8);
	}

	function alreadyOver() {
		onResetModal();
		onClearWitness();
		gameStore.setLastBuyer(OTHER_PK);
		gameStore.setDeadline(nowSec() - 30);
	}

	function freshRound() {
		onResetModal();
		onClearWitness();
		gameStore.setLastBuyer(PublicKey.default);
		gameStore.setDeadline(nowSec() + 35);
	}
</script>

<div class="dev-panel" class:collapsed>
	<button class="header" onclick={() => (collapsed = !collapsed)}>
		<span class="dot"></span>
		DEV PANEL
		<span class="chev">{collapsed ? '▸' : '▾'}</span>
	</button>

	{#if !collapsed}
		<div class="buttons">
			<button class="dev-btn win" onclick={winLive}>
				🏆 I win (live)
			</button>
			<button class="dev-btn lose" onclick={loseLive}>
				😿 Other wins (live)
			</button>
			<button class="dev-btn over" onclick={alreadyOver}>
				⏱ Already over (refresh)
			</button>
			<button class="dev-btn reset" onclick={freshRound}>
				🔄 Reset round
			</button>
		</div>
	{/if}
</div>

<style>
	.dev-panel {
		position: fixed;
		top: 12px;
		right: 12px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px;
		background: rgba(15, 15, 25, 0.92);
		border: 1px dashed #ff0080;
		border-radius: 8px;
		z-index: 10000;
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
		box-shadow: 0 6px 24px rgba(0, 0, 0, 0.5);
		min-width: 180px;
	}

	.header {
		display: flex;
		align-items: center;
		gap: 8px;
		background: transparent;
		border: 0;
		color: #ff66b3;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.5px;
		text-transform: uppercase;
		cursor: pointer;
		padding: 0 2px;
	}

	.chev {
		margin-left: auto;
		font-size: 10px;
		opacity: 0.7;
	}

	.dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: #ff0080;
		box-shadow: 0 0 8px #ff0080;
		animation: blink 1.4s ease-in-out infinite;
	}

	.buttons {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.dev-btn {
		padding: 7px 10px;
		border-radius: 5px;
		border: 1px solid transparent;
		background: rgba(255, 255, 255, 0.04);
		color: #fff;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 11px;
		font-weight: 600;
		text-align: left;
		cursor: pointer;
		transition: background 0.12s, transform 0.12s;
	}

	.dev-btn:hover {
		transform: translateX(2px);
	}

	.dev-btn.win {
		border-color: rgba(250, 204, 21, 0.5);
		color: #facc15;
	}
	.dev-btn.win:hover { background: rgba(250, 204, 21, 0.12); }

	.dev-btn.lose {
		border-color: rgba(248, 113, 113, 0.5);
		color: #fca5a5;
	}
	.dev-btn.lose:hover { background: rgba(248, 113, 113, 0.12); }

	.dev-btn.over {
		border-color: rgba(103, 232, 249, 0.5);
		color: #67e8f9;
	}
	.dev-btn.over:hover { background: rgba(103, 232, 249, 0.12); }

	.dev-btn.reset {
		border-color: rgba(167, 139, 250, 0.5);
		color: #c4b5fd;
	}
	.dev-btn.reset:hover { background: rgba(167, 139, 250, 0.12); }

	@keyframes blink {
		0%, 100% { opacity: 1; }
		50% { opacity: 0.3; }
	}
</style>
