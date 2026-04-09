import { writable, derived } from 'svelte/store';
import type { PublicKey } from '@solana/web3.js';

interface WalletState {
	connected: boolean;
	publicKey: PublicKey | null;
	displayAddress: string;
	connecting: boolean;
	walletName: string | null;
}

const initial: WalletState = {
	connected: false,
	publicKey: null,
	displayAddress: '',
	connecting: false,
	walletName: null,
};

function createWalletStore() {
	const { subscribe, set, update } = writable<WalletState>(initial);

	return {
		subscribe,

		connect: async (adapterName?: string) => {
			update((s) => ({ ...s, connecting: true }));

			// Mock mode: simulate wallet connection
			if (typeof window !== 'undefined' && (window as any).__MOCK_WALLET__) {
				const { PublicKey } = await import('@solana/web3.js');
				const mockPk = new PublicKey('11111111111111111111111111111112');
				update((s) => ({
					...s,
					connected: true,
					publicKey: mockPk,
					displayAddress: 'Mock...Wallet',
					connecting: false,
					walletName: 'Mock',
				}));
				return;
			}

			try {
				// Try Phantom first, then Solflare, then Backpack
				const solana = (window as any).solana || (window as any).phantom?.solana;
				if (solana?.isPhantom) {
					const resp = await solana.connect();
					const pk = resp.publicKey;
					const addr = pk.toBase58();
					set({
						connected: true,
						publicKey: pk,
						displayAddress: `${addr.slice(0, 4)}...${addr.slice(-4)}`,
						connecting: false,
						walletName: 'Phantom',
					});
					return;
				}

				const solflare = (window as any).solflare;
				if (solflare?.isSolflare) {
					await solflare.connect();
					const pk = solflare.publicKey;
					const addr = pk.toBase58();
					set({
						connected: true,
						publicKey: pk,
						displayAddress: `${addr.slice(0, 4)}...${addr.slice(-4)}`,
						connecting: false,
						walletName: 'Solflare',
					});
					return;
				}

				// No wallet found
				update((s) => ({ ...s, connecting: false }));
				alert('No Solana wallet found. Please install Phantom or Solflare.');
			} catch (err) {
				console.error('Wallet connection failed:', err);
				update((s) => ({ ...s, connecting: false }));
			}
		},

		disconnect: async () => {
			try {
				const solana = (window as any).solana || (window as any).phantom?.solana;
				if (solana?.disconnect) await solana.disconnect();
				const solflare = (window as any).solflare;
				if (solflare?.disconnect) await solflare.disconnect();
			} catch (_) {}
			set(initial);
		},

		reset: () => set(initial),
	};
}

export const walletStore = createWalletStore();
export const isConnected = derived(walletStore, ($w) => $w.connected);
export const publicKey = derived(walletStore, ($w) => $w.publicKey);
