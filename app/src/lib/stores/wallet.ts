import { writable, derived } from 'svelte/store';
import type { PublicKey, Transaction, VersionedTransaction } from '@solana/web3.js';
import { toastStore } from './toast';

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

// Browser wallet adapters inject themselves onto `window` at runtime.
// We narrow them here so the store doesn't sprinkle `as any` around.
//
// Both Phantom and Solflare expose `signAndSendTransaction` that takes a
// solana-web3.js Transaction (or VersionedTransaction) and returns the
// signature string. We rely on that single entry point instead of the
// older sign-then-send dance to keep the wiring small.
interface InjectedAdapter {
	isPhantom?: boolean;
	isSolflare?: boolean;
	publicKey?: PublicKey;
	connect(opts?: { onlyIfTrusted?: boolean }): Promise<{ publicKey: PublicKey }>;
	disconnect?(): Promise<void>;
	on?(event: 'connect' | 'disconnect' | 'accountChanged', cb: (arg?: PublicKey) => void): void;
	off?(event: 'connect' | 'disconnect' | 'accountChanged', cb: (arg?: PublicKey) => void): void;
	signAndSendTransaction?(
		tx: Transaction | VersionedTransaction
	): Promise<{ signature: string } | string>;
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

// localStorage key used to remember that the user *explicitly* clicked
// Disconnect. Phantom's trust model is "permanent until revoked" — if
// we don't record the intent locally, autoConnect will silently bring
// the session back on the next page load, which isn't what the user
// asked for. All Solana dApps implement this flag for the same reason.
const MANUAL_DISCONNECT_KEY = 'lcs:walletManuallyDisconnected';

function markManuallyDisconnected(): void {
	try {
		localStorage.setItem(MANUAL_DISCONNECT_KEY, '1');
	} catch {
		// Private mode / storage quota errors — ignore; worst case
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

function pickAdapter(win: SolanaWindow): InjectedAdapter | null {
	const phantom = win.solana ?? win.phantom?.solana;
	if (phantom?.isPhantom) return phantom;
	if (win.solflare?.isSolflare) return win.solflare;
	return null;
}

/**
 * Phantom and Solflare inject their providers asynchronously. If we
 * run on `onMount` the provider may not be on `window` yet. Poll for
 * up to `timeoutMs` before giving up. Resolves immediately if the
 * provider is already available.
 */
async function waitForAdapter(timeoutMs = 2000): Promise<InjectedAdapter | null> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const win = getWin();
		if (!win) return null;
		const adapter = pickAdapter(win);
		if (adapter) return adapter;
		await new Promise((r) => setTimeout(r, 75));
	}
	return null;
}

function isMobile(): boolean {
	if (typeof navigator === 'undefined') return false;
	return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
}

/**
 * On iOS Safari and Chrome-iOS, Phantom does NOT inject window.solana
 * into the page: the mobile app has its own in-app browser that does
 * the injection. The canonical fix across Solana dApps is to redirect
 * into Phantom's universal link, which opens the same URL inside the
 * Phantom app's browser where the provider is available and the
 * normal connect flow just works. If Phantom isn't installed, the
 * universal link falls back to the App Store / Play Store page.
 */
function openInPhantom(): void {
	if (typeof window === 'undefined') return;
	const target = window.location.href;
	const encoded = encodeURIComponent(target);
	window.location.href = `https://phantom.app/ul/browse/${encoded}?ref=${encoded}`;
}

// Store state at page load — we haven't yet attempted autoConnect so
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

// Active adapter reference. Stored at module scope (rather than inside
// the writable state) because Transaction-signing methods aren't part
// of the serializable UI state — keeping them out of the store keeps
// `subscribe` shallow-comparable and avoids accidental reactivity on a
// non-reactive object.
let activeAdapter: InjectedAdapter | null = null;

// `connect` and `accountChanged` listeners installed on the active
// adapter. Tracked here so we can remove them cleanly on disconnect
// without leaking references if the user hot-swaps wallets.
type AdapterListener = (arg?: PublicKey) => void;
let disconnectListener: AdapterListener | null = null;
let accountChangedListener: AdapterListener | null = null;

function createWalletStore() {
	const { subscribe, set, update } = writable<WalletState>(initial);

	function applyConnected(
		adapter: InjectedAdapter,
		pk: PublicKey,
		walletName: 'Phantom' | 'Solflare'
	) {
		activeAdapter = adapter;
		const addr = pk.toBase58();
		set({
			connected: true,
			publicKey: pk,
			displayAddress: `${addr.slice(0, 4)}...${addr.slice(-4)}`,
			connecting: false,
			walletName,
			booting: false,
		});

		// Analytics — fire a single connected event per session transition.
		// Dynamic import so this store stays SSR-safe and doesn't pull
		// posthog-js into the hot path. Failures swallowed inside track().
		void import('$lib/analytics/events').then(({ track }) => {
			track('wallet_connected', { wallet: walletName });
		});

		// Install listeners so Phantom's own disconnect / account-switch
		// UI flows propagate into our store instead of leaving the page
		// stuck on a stale pubkey. We only wire these once per adapter
		// session and tear them down in `disconnect()`.
		if (adapter.on) {
			disconnectListener = () => {
				removeAdapterListeners(adapter);
				activeAdapter = null;
				set(disconnected);
			};
			accountChangedListener = (next?: PublicKey) => {
				if (!next) {
					// Phantom sends `accountChanged(null)` when the user
					// switches to an account that hasn't trusted the site.
					// We have to re-prompt in that case.
					removeAdapterListeners(adapter);
					activeAdapter = null;
					set(disconnected);
					return;
				}
				const a = next.toBase58();
				set({
					connected: true,
					publicKey: next,
					displayAddress: `${a.slice(0, 4)}...${a.slice(-4)}`,
					connecting: false,
					walletName,
					booting: false,
				});
			};
			adapter.on('disconnect', disconnectListener);
			adapter.on('accountChanged', accountChangedListener);
		}
	}

	function removeAdapterListeners(adapter: InjectedAdapter) {
		if (!adapter.off) return;
		if (disconnectListener) {
			adapter.off('disconnect', disconnectListener);
			disconnectListener = null;
		}
		if (accountChangedListener) {
			adapter.off('accountChanged', accountChangedListener);
			accountChangedListener = null;
		}
	}

	/**
	 * Shared connect path. `onlyIfTrusted=true` is used on page load to
	 * silently reconnect a previously-approved site without showing the
	 * Phantom popup — matches the behavior of every other Solana dApp.
	 * The interactive button path calls with the default (false).
	 */
	async function connectInner(onlyIfTrusted: boolean): Promise<void> {
		const win = getWin();
		if (!win) return;

		// If the user explicitly clicked Disconnect last session, don't
		// silently reconnect on page load — honor the intent. The
		// interactive Connect path (`onlyIfTrusted=false`) clears the
		// flag below before running, so clicking Connect always works.
		if (onlyIfTrusted && wasManuallyDisconnected()) {
			update((s) => ({ ...s, booting: false }));
			return;
		}

		// Interactive connect implies the user wants in — drop the
		// manual-disconnect flag so a subsequent refresh autoConnects.
		if (!onlyIfTrusted) {
			clearManualDisconnect();
		}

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
				booting: false,
			}));
			return;
		}

		try {
			// Poll briefly for the injected adapter. On autoConnect this
			// matters because Phantom / Solflare inject their providers
			// asynchronously and `onMount` usually fires before they're
			// ready. On the interactive path the shorter window covers
			// a click landing just as the provider is finishing its
			// injection, without stalling iOS Safari where no provider
			// is ever going to arrive.
			const adapter = await waitForAdapter(onlyIfTrusted ? 2000 : 500);

			if (adapter?.isPhantom) {
				const resp = await adapter.connect({ onlyIfTrusted });
				applyConnected(adapter, resp.publicKey, 'Phantom');
				return;
			}

			if (adapter?.isSolflare) {
				await adapter.connect({ onlyIfTrusted });
				const pk = adapter.publicKey;
				if (!pk) throw new Error('Solflare returned no public key');
				applyConnected(adapter, pk, 'Solflare');
				return;
			}

			// No wallet found on this page. On iOS Safari and
			// Chrome-iOS, Phantom never injects window.solana: the
			// provider only exists inside Phantom's own in-app browser.
			// Bouncing into that browser via Phantom's universal link
			// is the working flow and what every other Solana dApp
			// does. Android has the same limitation in stock browsers.
			if (!onlyIfTrusted) {
				if (isMobile()) {
					openInPhantom();
					return;
				}
				toastStore.show({
					type: 'warning',
					text: 'No Solana wallet found. Install Phantom or Solflare to play.',
					duration: 6000,
				});
			}
		} catch (err) {
			if (onlyIfTrusted) {
				// Silent reconnect failing is the expected path when the
				// site hasn't been trusted yet, or when the extension is
				// locked. Log at debug level so it's visible but doesn't
				// spam the console.
				console.debug('[wallet] autoConnect skipped:', err);
				return;
			}
			console.error('Wallet connection failed:', err);
			toastStore.show({
				type: 'error',
				text: err instanceof Error ? err.message : 'Wallet connection failed',
			});
		} finally {
			// Always clear connecting + booting on the way out. If
			// applyConnected already set connected=true, this is a no-op
			// on the visible state; if we fell through to an error or
			// no-wallet path, this is what flips the navbar spinner to
			// the Connect button.
			update((s) => ({ ...s, connecting: false, booting: false }));
		}
	}

	return {
		subscribe,

		connect: () => connectInner(false),

		/**
		 * Silent reconnect attempted on page load. No-op if the user has
		 * never trusted this origin, or if no wallet is installed.
		 */
		autoConnect: () => connectInner(true),

		disconnect: async () => {
			const win = getWin();
			if (activeAdapter) removeAdapterListeners(activeAdapter);
			try {
				const phantom = win?.solana ?? win?.phantom?.solana;
				await phantom?.disconnect?.();
				await win?.solflare?.disconnect?.();
			} catch (err) {
				console.warn('Wallet disconnect error:', err);
			}
			// Persist the intent so the next page load doesn't
			// silently reconnect — Phantom's trust is forever, so this
			// flag is the only way for the dApp to remember that the
			// user meant to log out.
			markManuallyDisconnected();
			activeAdapter = null;
			set(disconnected);
		},

		/**
		 * Hand a fully-built (but unsigned) Transaction to the active
		 * adapter for signing + send. Throws if no wallet is connected
		 * or if the user rejects the prompt.
		 *
		 * Both Phantom and Solflare return either a `{ signature }` object
		 * or a bare base58 string depending on the version, so we
		 * normalize to a string here.
		 */
		signAndSendTransaction: async (
			tx: Transaction | VersionedTransaction
		): Promise<string> => {
			if (!activeAdapter) {
				throw new Error('No wallet connected');
			}
			if (!activeAdapter.signAndSendTransaction) {
				throw new Error(
					'Connected wallet does not support signAndSendTransaction'
				);
			}
			const result = await activeAdapter.signAndSendTransaction(tx);
			if (typeof result === 'string') return result;
			return result.signature;
		},
	};
}

export const walletStore = createWalletStore();
export const isConnected = derived(walletStore, ($w) => $w.connected);
export const publicKey = derived(walletStore, ($w) => $w.publicKey);
export const isBooting = derived(walletStore, ($w) => $w.booting);
