import { DECIMALS, SOLSCAN_BASE } from '$lib/solana/constants';

export function solscanAddress(addr: string): string {
	return `${SOLSCAN_BASE}/account/${addr}`;
}

export function solscanTx(sig: string): string {
	return `${SOLSCAN_BASE}/tx/${sig}`;
}

export function truncateAddress(address: string, chars = 4): string {
	if (address.length <= chars * 2 + 3) return address;
	return `${address.slice(0, chars)}...${address.slice(-chars)}`;
}

/** Format raw token base units (10^-decimals) as a whole-token amount. */
export function formatTokenAmountFull(raw: number, decimals = DECIMALS): string {
	const amount = raw / 10 ** decimals;
	return amount.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

export function formatTimer(secondsLeft: number): string {
	if (secondsLeft <= 0) return '00:00';
	if (secondsLeft < 60) {
		const s = Math.floor(secondsLeft);
		const ms = Math.floor((secondsLeft % 1) * 100);
		return `${s.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}`;
	}
	const m = Math.floor(secondsLeft / 60);
	const s = Math.floor(secondsLeft % 60);
	return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export function formatTimeAgo(timestamp: number): string {
	const now = Date.now() / 1000;
	const diff = now - timestamp;
	if (diff < 5) return 'just now';
	if (diff < 60) return `${Math.floor(diff)}s ago`;
	if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
	if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
	return `${Math.floor(diff / 86400)}d ago`;
}

export function formatDuration(seconds: number): string {
	if (seconds < 60) return `${seconds}s`;
	const h = Math.floor(seconds / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	const s = seconds % 60;
	if (h > 0) return s > 0 ? `${h}h ${m}m ${s}s` : `${h}h ${m}m`;
	return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

export function formatDateTime(unixSeconds: number): string {
	return new Date(unixSeconds * 1000).toLocaleString(undefined, {
		year: 'numeric',
		month: 'short',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
	});
}

/**
 * Parse a token amount the API sends as a decimal string (numeric(40,0)
 * in Postgres) into a number of base units.
 */
export function rawAmountToNumber(value: string): number {
	const n = Number(value);
	if (!Number.isFinite(n)) throw new Error(`invalid token amount from API: ${value}`);
	return n;
}
