<script lang="ts">
	import '../app.css';
	import { onMount, onDestroy } from 'svelte';
	import { page } from '$app/state';
	import type { LiveHandle } from '$lib/solana/subscription';

	let { children } = $props();
	let liveHandle: LiveHandle | null = null;
	let simCleanup: (() => void) | null = null;

	// `/` is a static teaser. It must not open a WebSocket, run the
	// indexer history load on cold visit, or poll wallet balances. Only
	// `/arena` and `/live` need the live data layer. The previous
	// implementation booted everything globally; that turned the
	// landing into a heavy page that connected wallets and burned RPC
	// budget on every casual visitor.
	function pathNeedsLive(path: string): boolean {
		return path.startsWith('/arena') || path.startsWith('/live');
	}

	// Dev-only simulator. `?sim=1` on /arena replaces the live
	// subscription with a fake active round that keeps refreshing
	// every 18 seconds. Used to visually exercise the active-round
	// HUD when mainnet is settled.
	function isSimMode(url: URL): boolean {
		return url.searchParams.get('sim') === '1';
	}

	onMount(async () => {
		// Buffer polyfill for Solana libs. Must run before any Solana
		// connection is created, hence the await.
		if (typeof globalThis.Buffer === 'undefined') {
			const { Buffer } = await import('buffer');
			(globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
		}

		// Analytics always boots. PostHog is cheap and the funnel
		// numbers from `/` matter as much as the ones from `/arena`.
		import('$lib/analytics/init').then(({ initAnalytics }) => {
			initAnalytics().catch((err) => {
				console.warn('initAnalytics failed:', err);
			});
		});

		if (!pathNeedsLive(page.url.pathname)) return;

		if (isSimMode(page.url)) {
			const { startSimulator } = await import('$lib/dev/simulate');
			simCleanup = startSimulator();
			console.info('[arena] simulator mode active. Live wiring skipped.');
			return;
		}

		const [
			{ bootstrapLive },
			{ historyStore },
			{ walletStore }
		] = await Promise.all([
			import('$lib/solana/subscription'),
			import('$lib/stores/history'),
			import('$lib/stores/wallet')
		]);

		walletStore.autoConnect().catch(() => {});
		historyStore.load().catch(() => {});
		bootstrapLive()
			.then((h) => {
				liveHandle = h;
			})
			.catch((err) => {
				console.error('bootstrapLive failed:', err);
			});
	});

	onDestroy(() => {
		void liveHandle?.teardown();
		simCleanup?.();
	});
</script>

{@render children()}
