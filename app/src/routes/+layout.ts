// Polyfill Buffer in the browser before any module that depends on it
// (most of the Solana stack) gets evaluated. ESM static imports run
// before the module body, so by the time `+layout.svelte` (or anything
// it imports) loads, `globalThis.Buffer` is set.
import { Buffer } from 'buffer';
if (typeof globalThis.Buffer === 'undefined') {
	(globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
}

// Disable SSR — @solana/web3.js depends on Node APIs (Buffer, crypto)
export const ssr = false;
export const prerender = true;
