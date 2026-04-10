import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

export default defineConfig({
	plugins: [
		// Polyfills for Node built-ins (Buffer, crypto, stream, ...) needed
		// by @solana/web3.js and the Anchor stack in the browser. Without
		// this, Vite externalizes `buffer` and runtime decoding fails.
		nodePolyfills({
			include: ['buffer', 'crypto', 'stream', 'util'],
			globals: {
				Buffer: true,
				global: true,
				process: true
			},
			protocolImports: true
		}),
		sveltekit()
	],
	define: {
		'process.env.BROWSER': true,
		'process.env.NODE_DEBUG': '""'
	},
	optimizeDeps: {
		include: ['@solana/web3.js', '@coral-xyz/anchor']
	}
});
