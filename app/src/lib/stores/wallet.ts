import { writable, derived } from 'svelte/store';
import type { PublicKey } from '@solana/web3.js';
import { toastStore } from './toast';

interface WalletState {
	connected: boolean;
	publicKey: PublicKey | null;
	displayAddress: string;
	connecting: boolean;
	walletName: string | null;
}

// Browser wallet adapters inject themselves onto `window` at runtime.
// We narrow them here so the store doesn't sprinkle `as any` around.
interface InjectedAdapter {
	isPhantom?: boolean;
	isSolflare?: boolean;
	publicKey?: PublicKey;
	connect(): Promise<{ publicKey: PublicKey }>;
	disconnect?(): Promise<void>;
}

interface SolanaWindow {
	solana?: InjectedAdapter;
	phantom?: { solana?: InjectedAdapter };
	solflare?: InjectedAdapter;
	__MOCK_WALLET__?: boolean;
}

function getWin(): SolanaWindow | null {
	return typeof window === 'undefined' ? null : (window as unknown as SolanaWindow);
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

		connect: async () => {
			const win = getWin();
			if (!win) return;

			update((s) => ({ ...s, connecting: true }));

			// Mock mode: simulate wallet connection
			if (win.__MOCK_WALLET__) {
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
				// Try Phantom first, then Solflare.
				const phantom = win.solana ?? win.phantom?.solana;
				if (phantom?.isPhantom) {
					const resp = await phantom.connect();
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

				const solflare = win.solflare;
				if (solflare?.isSolflare) {
					await solflare.connect();
					const pk = solflare.publicKey;
					if (!pk) throw new Error('Solflare returned no public key');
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
				toastStore.show({
					type: 'warning',
					text: 'No Solana wallet found. Install Phantom or Solflare to play.',
					duration: 6000,
				});
			} catch (err) {
				console.error('Wallet connection failed:', err);
				update((s) => ({ ...s, connecting: false }));
				toastStore.show({
					type: 'error',
					text: err instanceof Error ? err.message : 'Wallet connection failed',
				});
			}
		},

		disconnect: async () => {
			const win = getWin();
			try {
				const phantom = win?.solana ?? win?.phantom?.solana;
				await phantom?.disconnect?.();
				await win?.solflare?.disconnect?.();
			} catch (err) {
				console.warn('Wallet disconnect error:', err);
			}
			set(initial);
		},

		reset: () => set(initial),
	};
}

export const walletStore = createWalletStore();
export const isConnected = derived(walletStore, ($w) => $w.connected);
export const publicKey = derived(walletStore, ($w) => $w.publicKey);
