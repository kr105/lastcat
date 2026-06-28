<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import type { LiveHandle } from '$lib/solana/subscription';
	import WalletModal from '../components/WalletModal.svelte';

	let { children } = $props();
	let bufferReady: Promise<void> | null = null;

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

	function ensureBuffer(): Promise<void> {
		bufferReady ??= (async () => {
			// Buffer polyfill for Solana libs. Must run before any Solana
			// connection is created.
			if ('Buffer' in globalThis) return;
			const { Buffer } = await import('buffer');
			(globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
		})();
		return bufferReady;
	}

	onMount(() => {
		// Analytics always boots. PostHog is cheap and the funnel
		// numbers from `/` matter as much as the ones from `/arena`.
		import('$lib/analytics/init').then(({ initAnalytics }) => {
			initAnalytics().catch((err) => {
				console.warn('initAnalytics failed:', err);
			});
		});

		// Wallet autoConnect on every route. A silent, local wallet
		// extension call (no WebSocket, RPC, or history load), so it sits
		// outside the heavy live-data gate below and resolves `isBooting`
		// on the landing and in sim mode as well as the live arena.
		import('$lib/stores/wallet').then(({ walletStore }) => {
			walletStore.autoConnect().catch(() => {});
		});
	});

	$effect(() => {
		const url = page.url;
		const pathname = url.pathname;

		if (!pathNeedsLive(pathname)) return;

		let cancelled = false;
		let routeLiveHandle: LiveHandle | null = null;
		let routeSimCleanup: (() => void) | null = null;

		if (isSimMode(url)) {
			import('$lib/dev/simulate')
				.then(({ startSimulator }) => {
					if (cancelled) return;
					routeSimCleanup = startSimulator();
					console.info('[arena] simulator mode active. Live wiring skipped.');
				})
				.catch((err) => {
					if (!cancelled) console.error('simulator bootstrap failed:', err);
				});
		} else {
			(async () => {
				await ensureBuffer();
				const [
					{ bootstrapLive },
					{ historyStore }
				] = await Promise.all([
					import('$lib/solana/subscription'),
					import('$lib/stores/history')
				]);

				if (cancelled) return;

				historyStore.load().catch(() => {});
				const handle = await bootstrapLive();
				if (cancelled) {
					await handle.teardown();
					return;
				}
				routeLiveHandle = handle;
			})().catch((err) => {
				if (!cancelled) console.error('bootstrapLive failed:', err);
			});
		}

		return () => {
			cancelled = true;
			void routeLiveHandle?.teardown();
			routeSimCleanup?.();
		};
	});
</script>

{@render children()}
<WalletModal />
