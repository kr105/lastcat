import { getWallets } from '@wallet-standard/app';
import type { Wallet } from '@wallet-standard/base';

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
 * Detected Standard wallets that match the curated whitelist, in a stable
 * curated order, followed by any curated wallet that is NOT installed
 * (shown with an install link). One entry per curated wallet.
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
	});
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
