import adapter from '@sveltejs/adapter-static';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	compilerOptions: {
		runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true)
	},
	kit: {
		adapter: adapter({
			pages: 'build',
			assets: 'build',
			fallback: 'index.html',
			precompress: false,
			strict: true
		}),
		// CSP via SvelteKit auto-hashing. In 'auto' mode, SvelteKit computes
		// SHA-256 hashes for its own inline scripts and styles at build time
		// and emits them inside a meta http-equiv tag. Doing this via the
		// _headers file would force us to allow 'unsafe-inline'.
		//
		// connect-src covers: the lastcat API worker, Helius (mainnet and
		// devnet), public Solana RPCs, and WebSocket variants of each.
		// Wallet adapters (Phantom, Backpack, Solflare) communicate through
		// window.postMessage and do not require any CSP allowance.
		csp: {
			mode: 'auto',
			directives: {
				'default-src': ["'self'"],
				'script-src': ["'self'", "'wasm-unsafe-eval'"],
				'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
				'font-src': ["'self'", 'https://fonts.gstatic.com'],
				'img-src': ["'self'", 'data:', 'blob:'],
				'connect-src': [
					"'self'",
					'https://*.lastcat.gg',
					'https://*.helius-rpc.com',
					'wss://*.helius-rpc.com',
					'https://api.mainnet-beta.solana.com',
					'wss://api.mainnet-beta.solana.com',
					'https://api.devnet.solana.com',
					'wss://api.devnet.solana.com'
				],
				'frame-ancestors': ["'none'"],
				'base-uri': ["'self'"],
				'form-action': ["'self'"],
				'object-src': ["'none'"]
			}
		}
	}
};

export default config;
