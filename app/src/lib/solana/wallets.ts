import { getWallets } from '@wallet-standard/app';
import type { Wallet, WalletAccount } from '@wallet-standard/base';
import { PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';
import { CLUSTER } from './constants';
import { getConnection } from './connection';

// Curated fast-signing wallets only. Hardware (Ledger/Trezor), relay
// (WalletConnect), and custodial/social (TipLink/Google) are excluded by
// design: they cannot verify-and-sign inside a 5s-floor round.
export const CURATED: Record<string, { label: string; installUrl: string; fallbackIcon: string }> = {
	phantom: {
		label: 'Phantom',
		installUrl: 'https://phantom.app/download',
		fallbackIcon: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj48cmVjdCB3aWR0aD0iMTAwIiBoZWlnaHQ9IjEwMCIgcng9IjIyIiBmaWxsPSIjYWI5ZmYyIi8+PHRleHQgeD0iNTAiIHk9IjY4IiBmb250LWZhbWlseT0iQXJpYWwsc2Fucy1zZXJpZiIgZm9udC1zaXplPSI1MiIgZm9udC13ZWlnaHQ9ImJvbGQiIGZpbGw9IndoaXRlIiB0ZXh0LWFuY2hvcj0ibWlkZGxlIj5QPC90ZXh0Pjwvc3ZnPg==',
	},
	solflare: {
		label: 'Solflare',
		installUrl: 'https://solflare.com/download',
		fallbackIcon: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj48cmVjdCB3aWR0aD0iMTAwIiBoZWlnaHQ9IjEwMCIgcng9IjIyIiBmaWxsPSIjZmM3MjI3Ii8+PHRleHQgeD0iNTAiIHk9IjY4IiBmb250LWZhbWlseT0iQXJpYWwsc2Fucy1zZXJpZiIgZm9udC1zaXplPSI1MiIgZm9udC13ZWlnaHQ9ImJvbGQiIGZpbGw9IndoaXRlIiB0ZXh0LWFuY2hvcj0ibWlkZGxlIj5TPC90ZXh0Pjwvc3ZnPg==',
	},
	backpack: {
		label: 'Backpack',
		installUrl: 'https://backpack.app/downloads',
		fallbackIcon: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj48cmVjdCB3aWR0aD0iMTAwIiBoZWlnaHQ9IjEwMCIgcng9IjIyIiBmaWxsPSIjZTMzZTNmIi8+PHRleHQgeD0iNTAiIHk9IjY4IiBmb250LWZhbWlseT0iQXJpYWwsc2Fucy1zZXJpZiIgZm9udC1zaXplPSI1MiIgZm9udC13ZWlnaHQ9ImJvbGQiIGZpbGw9IndoaXRlIiB0ZXh0LWFuY2hvcj0ibWlkZGxlIj5CPC90ZXh0Pjwvc3ZnPg==',
	},
};

export function normalizeName(name: string): string {
	return name.trim().toLowerCase().replace(/\s+wallet$/, '');
}

export interface GameWallet {
	name: string;
	norm: string;
	icon: string;
	installed: boolean;
	wallet: Wallet | null;
	installUrl: string;
}

const SOLANA_PREFIX = 'solana:';

function isSolanaWallet(w: Wallet): boolean {
	return w.chains.some((c) => c.startsWith(SOLANA_PREFIX));
}

/**
 * Detected Standard wallets that match the curated whitelist. Installed
 * wallets come first (in curated order), followed by uninstalled wallets
 * (also in curated order). One entry per curated wallet.
 */
export function listGameWallets(): GameWallet[] {
	const detected = new Map<string, Wallet>();
	for (const w of getWallets().get()) {
		if (!isSolanaWallet(w)) continue;
		const norm = normalizeName(w.name);
		if (norm in CURATED && !detected.has(norm)) detected.set(norm, w);
	}
	return Object.keys(CURATED).map((norm) => {
		const meta = CURATED[norm];
		const w = detected.get(norm) ?? null;
		return {
			name: meta.label,
			norm,
			icon: w?.icon ?? meta.fallbackIcon,
			installed: !!w,
			wallet: w,
			installUrl: meta.installUrl,
		};
	}).sort((a, b) => Number(b.installed) - Number(a.installed));
}

/** Re-run cb whenever a wallet registers/unregisters. Returns unsubscribe. */
export function onWalletsChange(cb: () => void): () => void {
	const wallets = getWallets();
	const off1 = wallets.on('register', cb);
	const off2 = wallets.on('unregister', cb);
	return () => {
		off1();
		off2();
	};
}

export const CHAIN = `solana:${CLUSTER}` as `solana:${string}`;

export interface ConnectedWallet {
	wallet: Wallet;
	account: WalletAccount;
	publicKey: PublicKey;
}

function feature<T>(w: Wallet, id: string): T | undefined {
	return (w.features as Record<string, unknown>)[id] as T | undefined;
}

/**
 * Connect via the Wallet Standard `standard:connect` feature. `silent:true`
 * is used by autoConnect: it returns already-authorized accounts without a
 * popup, and resolves empty if the origin is not trusted. Picks the first
 * account that advertises the active cluster chain.
 */
export async function connectWallet(
	w: Wallet,
	opts: { silent?: boolean } = {},
): Promise<ConnectedWallet> {
	const connect = feature<{ connect: (i?: { silent?: boolean }) => Promise<{ accounts: readonly WalletAccount[] }> }>(
		w,
		'standard:connect',
	);
	if (!connect) throw new Error(`${w.name} does not support standard:connect`);
	const { accounts } = await connect.connect(opts.silent ? { silent: true } : undefined);
	const account =
		accounts.find((a) => a.chains.includes(CHAIN)) ?? accounts[0];
	if (!account) throw new Error('No account authorized');
	if (!account.chains.includes(CHAIN)) {
		throw new Error(`${w.name} has no ${CHAIN} account. Switch network in the wallet.`);
	}
	return { wallet: w, account, publicKey: new PublicKey(account.publicKey) };
}

export function disconnectWallet(w: Wallet): Promise<void> {
	const d = feature<{ disconnect: () => Promise<void> }>(w, 'standard:disconnect');
	return d ? d.disconnect() : Promise.resolve();
}

/**
 * Bridge the store's existing `signAndSendTransaction(Transaction)` contract
 * to the Wallet Standard byte-oriented features. Prefer
 * `solana:signAndSendTransaction` (wallet broadcasts); fall back to
 * `solana:signTransaction` + the app Connection.
 */
export async function signAndSend(
	account: WalletAccount,
	wallet: Wallet,
	txBytes: Uint8Array,
): Promise<string> {
	const sas = feature<{
		signAndSendTransaction: (i: {
			account: WalletAccount;
			transaction: Uint8Array;
			chain: string;
		}) => Promise<readonly { signature: Uint8Array }[]>;
	}>(wallet, 'solana:signAndSendTransaction');
	if (sas && account.features.includes('solana:signAndSendTransaction')) {
		const [{ signature }] = await sas.signAndSendTransaction({ account, transaction: txBytes, chain: CHAIN });
		return bs58.encode(signature);
	}
	const st = feature<{
		signTransaction: (i: {
			account: WalletAccount;
			transaction: Uint8Array;
			chain: string;
		}) => Promise<readonly { signedTransaction: Uint8Array }[]>;
	}>(wallet, 'solana:signTransaction');
	if (!st) throw new Error(`${wallet.name} cannot sign Solana transactions`);
	const [{ signedTransaction }] = await st.signTransaction({ account, transaction: txBytes, chain: CHAIN });
	return getConnection().sendRawTransaction(signedTransaction, { skipPreflight: false });
}

/** Subscribe to the wallet's `standard:events` change event. */
export function onAccountsChange(
	wallet: Wallet,
	cb: (accounts: readonly WalletAccount[]) => void,
): () => void {
	const ev = feature<{ on: (e: 'change', l: (p: { accounts?: readonly WalletAccount[] }) => void) => () => void }>(
		wallet,
		'standard:events',
	);
	if (!ev) return () => {};
	return ev.on('change', (p) => {
		if (p.accounts) cb(p.accounts);
	});
}
