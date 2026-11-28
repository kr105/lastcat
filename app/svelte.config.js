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
		// CSP via SvelteKit auto-hashing. In 'auto' mode on prerendered
		// pages, SvelteKit hashes its inline bootstrap script at build time
		// and emits the policy in a <meta http-equiv> tag. Doing this via
		// the _headers file would force us to allow 'unsafe-inline' for
		// scripts. A meta CSP cannot carry frame-ancestors; framing is
		// blocked by X-Frame-Options in static/_headers instead.
		//
		// connect-src covers: the lastcat API worker, Helius (mainnet and
		// devnet), public Solana RPCs, and WebSocket variants of each.
		// Extension wallets (Phantom, Backpack, Solflare) talk to the page
		// through window.postMessage and need no CSP allowance.
		//
		// Cloudflare Web Analytics: Pages auto-injects a beacon script from
		// static.cloudflareinsights.com that reports back to
		// cloudflareinsights.com. Both hosts need CSP allowance or the
		// script is blocked by script-src.
		//
		// PostHog: product analytics + autocapture + error tracking.
		// The SDK itself is bundled, but it lazy-loads extension scripts
		// (exception autocapture etc.) from us-assets.i.posthog.com and
		// sends events to us.i.posthog.com, so both hosts are allowed.
		csp: {
			mode: 'auto',
			directives: {
				'default-src': ["'self'"],
				'script-src': [
					"'self'",
					"'wasm-unsafe-eval'",
					'https://static.cloudflareinsights.com',
					'https://us-assets.i.posthog.com',
					'https://us.i.posthog.com'
				],
				'style-src': ["'self'", "'unsafe-inline'"],
				'font-src': ["'self'"],
				'img-src': ["'self'", 'data:', 'blob:'],
				'connect-src': [
					"'self'",
					'https://api.lastcatstanding.net',
					'https://*.helius-rpc.com',
					'wss://*.helius-rpc.com',
					'https://api.mainnet-beta.solana.com',
					'wss://api.mainnet-beta.solana.com',
					'https://api.devnet.solana.com',
					'wss://api.devnet.solana.com',
					'https://cloudflareinsights.com',
					'https://us.i.posthog.com',
					'https://us-assets.i.posthog.com'
				],
				'worker-src': ["'self'", 'blob:'],
				'base-uri': ["'self'"],
				'form-action': ["'self'"],
				'object-src': ["'none'"]
			}
		}
	}
};

export default config;
