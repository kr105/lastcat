import { writable, derived } from 'svelte/store';
import { PublicKey, type Transaction, type VersionedTransaction } from '@solana/web3.js';
import { toastStore } from './toast';
import {
	connectWallet, disconnectWallet, signAndSend, onAccountsChange,
	listGameWallets, type ConnectedWallet, type GameWallet,
} from '../solana/wallets';
import { assertTransactionFeePayerMatchesActive } from '$lib/solana/preflightTypes';
import { clearAllPendingDebits } from '$lib/solana/pendingDebits';

interface WalletState {
	connected: boolean;
	publicKey: PublicKey | null;
	displayAddress: string;
	connecting: boolean;
	walletName: string | null;
	// True until the first autoConnect attempt settles (success OR
	// confirmed-not-trusted). Used by the navbar to render a spinner
	// instead of flashing "Connect Wallet" before we know whether the
	// user is already logged in.
	booting: boolean;
}

// localStorage key used to remember that the user *explicitly* clicked
// Disconnect. Phantom's trust model is "permanent until revoked". if
// we don't record the intent locally, autoConnect will silently bring
// the session back on the next page load, which isn't what the user
// asked for. All Solana dApps implement this flag for the same reason.
const MANUAL_DISCONNECT_KEY = 'lcs:walletManuallyDisconnected';
const LAST_WALLET_KEY = 'lcs:lastWalletName';

function markManuallyDisconnected(): void {
	try {
		localStorage.setItem(MANUAL_DISCONNECT_KEY, '1');
	} catch {
		// Private mode / storage quota errors. ignore; worst case
		// autoConnect re-runs next load, same as before the flag existed.
	}
}

function clearManualDisconnect(): void {
	try {
		localStorage.removeItem(MANUAL_DISCONNECT_KEY);
	} catch {
		// See markManuallyDisconnected.
	}
}

function wasManuallyDisconnected(): boolean {
	try {
		return localStorage.getItem(MANUAL_DISCONNECT_KEY) === '1';
	} catch {
		return false;
	}
}

/**
 * On iOS Safari / Chrome-iOS, Phantom does NOT inject a Standard wallet
 * into a normal mobile browser: the wallet only exists inside Phantom's
 * own in-app browser. Redirecting into Phantom's universal link reopens
 * the same URL there, where the Wallet Standard flow just works. This is
 * exposed only as an EXPLICIT user action (a button in the wallet modal),
 * never an automatic redirect on connect, so it does not read as a
 * phishing bounce.
 */
function redirectToPhantomBrowser(): void {
	if (typeof window === 'undefined') return;
	const target = window.location.href;
	const encoded = encodeURIComponent(target);
	window.location.href = `https://phantom.app/ul/browse/${encoded}?ref=${encoded}`;
}

// Store state at page load. we haven't yet attempted autoConnect so
// `booting` is true, which keeps the navbar showing a spinner instead
// of flashing "Connect Wallet".
const initial: WalletState = {
	connected: false,
	publicKey: null,
	displayAddress: '',
	connecting: false,
	walletName: null,
	booting: true,
};

// State used whenever we *post-boot* clear the wallet (user disconnect,
// accountChanged(null), reset). Same shape as `initial` but with
// `booting: false` so the navbar jumps straight to "Connect Wallet".
const disconnected: WalletState = { ...initial, booting: false };

// Active Wallet Standard connection. Stored at module scope (rather than
// inside the writable state) because signing methods aren't part of the
// serializable UI state.
let active: ConnectedWallet | null = null;

// Unsubscribe handle for the active wallet's `standard:events` listener.
let offChange: (() => void) | null = null;

export const walletModal = writable<{ open: boolean }>({ open: false });

function persistLast(norm: string) { try { localStorage.setItem(LAST_WALLET_KEY, norm); } catch {} }
function readLast(): string | null { try { return localStorage.getItem(LAST_WALLET_KEY); } catch { return null; } }

function createWalletStore() {
	const { subscribe, set, update } = writable<WalletState>(initial);

	function autoConnectCandidates(last: string | null): GameWallet[] {
		const installed = listGameWallets().filter((w) => w.installed && w.wallet);
		if (!last) return installed;
		return installed.sort((a, b) => {
			if (a.norm === last) return -1;
			if (b.norm === last) return 1;
			return 0;
		});
	}

	function applyConnected(cw: ConnectedWallet, walletName: string) {
		active = cw;
		const addr = cw.publicKey.toBase58();
		set({
			connected: true,
			publicKey: cw.publicKey,
			displayAddress: `${addr.slice(0, 4)}...${addr.slice(-4)}`,
			connecting: false,
			walletName,
			booting: false,
		});

		// Analytics. fire a single connected event per session transition.
		// Dynamic import so this store stays SSR-safe and doesn't pull
		// posthog-js into the hot path. Failures swallowed inside track().
		void import('$lib/analytics/events').then(({ track }) => track('wallet_connected', { wallet: walletName }));

		// Wallet Standard 'change': accounts:[] => disconnected; changed account => update.
		offChange?.();
		offChange = onAccountsChange(cw.wallet, (accounts) => {
			const next = accounts.find((a) => a.chains.includes(cw.account.chains[0])) ?? accounts[0];
			if (!next) {
				clearAllPendingDebits();
				teardown();
				set(disconnected);
				return;
			}
			const pk = new PublicKey(next.publicKey);
			if (!active?.publicKey.equals(pk)) {
				// A real account switch invalidates the previous wallet's pending debits.
				clearAllPendingDebits();
			}
			active = { wallet: cw.wallet, account: next, publicKey: pk };
			const a = pk.toBase58();
			set({
				connected: true,
				publicKey: pk,
				displayAddress: `${a.slice(0, 4)}...${a.slice(-4)}`,
				connecting: false,
				walletName,
				booting: false,
			});
		});
	}

	function teardown() { offChange?.(); offChange = null; active = null; }

	async function selectWallet(gw: GameWallet) {
		if (!gw.installed || !gw.wallet) {
			if (typeof window !== 'undefined') window.open(gw.installUrl, '_blank', 'noopener');
			return;
		}
		clearManualDisconnect();
		update((s) => ({ ...s, connecting: true }));
		try {
			const cw = await connectWallet(gw.wallet);
			persistLast(gw.norm);
			applyConnected(cw, gw.name);
			walletModal.set({ open: false });
		} catch (err) {
			update((s) => ({ ...s, connecting: false }));
			toastStore.show({ type: 'error', text: err instanceof Error ? err.message : 'Wallet connection failed' });
		}
	}

	return {
		subscribe,
		getActivePublicKey: (): PublicKey | null => active?.publicKey ?? null,

		connect: () => {
			if (typeof window !== 'undefined' && (window as { __MOCK_WALLET__?: boolean }).__MOCK_WALLET__) {
				const mockPk = new PublicKey('11111111111111111111111111111112');
				set({
					connected: true,
					publicKey: mockPk,
					displayAddress: 'Mock...Wallet',
					connecting: false,
					walletName: 'Mock',
					booting: false,
				});
				return;
			}
			walletModal.set({ open: true });
		},

		openModal: () => walletModal.set({ open: true }),
		closeModal: () => { walletModal.set({ open: false }); update((s) => ({ ...s, connecting: false })); },
		select: (gw: GameWallet) => selectWallet(gw),

		/**
		 * Explicit "Open in Phantom" action for mobile browsers where no
		 * wallet is injected. User-initiated only (a modal button), never
		 * automatic. See redirectToPhantomBrowser.
		 */
		openInPhantom: () => redirectToPhantomBrowser(),

		/**
		 * Silent reconnect attempted on page load. No-op if the user has
		 * never trusted this origin, or if no wallet is installed.
		 */
		autoConnect: async () => {
			if (wasManuallyDisconnected()) { update((s) => ({ ...s, booting: false })); return; }
			const last = readLast();
			// Wallets inject async; poll briefly, preferring the remembered wallet
			// but still preserving silent reconnect for users from before this key existed.
			for (let i = 0; i < 20; i++) {
				const candidates = autoConnectCandidates(last);
				for (const gw of candidates) {
					if (!gw.wallet) continue;
					try {
						const cw = await connectWallet(gw.wallet, { silent: true });
						persistLast(gw.norm);
						applyConnected(cw, gw.name);
						return;
					} catch {
						// Silent connect can fail when a wallet is locked, on the wrong
						// cluster, or has not authorized this origin. Try the next wallet.
					}
				}
				await new Promise((r) => setTimeout(r, 100));
			}
			update((s) => ({ ...s, booting: false }));
		},

		disconnect: async () => {
			if (active) {
				try { await disconnectWallet(active.wallet); } catch (e) { console.warn('disconnect error', e); }
			}
			teardown();
			clearAllPendingDebits();
			markManuallyDisconnected();
			set(disconnected);
		},

		/**
		 * Hand a fully-built (but unsigned) Transaction to the active
		 * wallet for signing + send. Throws if no wallet is connected
		 * or if the user rejects the prompt.
		 */
		signAndSendTransaction: async (tx: Transaction | VersionedTransaction): Promise<string> => {
			if (!active) throw new Error('No wallet connected');
			// Last-line defense: never hand the wallet a tx whose fee payer is not
			// the currently-active account (account changed between build and sign).
			assertTransactionFeePayerMatchesActive(tx, active.publicKey);
			const bytes = 'version' in tx
				? (tx as VersionedTransaction).serialize()
				: (tx as Transaction).serialize({ requireAllSignatures: false, verifySignatures: false });
			return signAndSend(active.account, active.wallet, Uint8Array.from(bytes));
		},
	};
}

export const walletStore = createWalletStore();
export const isConnected = derived(walletStore, ($w) => $w.connected);
export const publicKey = derived(walletStore, ($w) => $w.publicKey);
export const isBooting = derived(walletStore, ($w) => $w.booting);
