import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [sveltekit()],
	define: {
		'process.env.BROWSER': true,
		'process.env.NODE_DEBUG': '""',
	},
	resolve: {
		alias: {
			buffer: 'buffer',
		},
	},
	optimizeDeps: {
		include: ['buffer', '@solana/web3.js', '@coral-xyz/anchor'],
	},
});
