<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import type { LiveHandle } from '$lib/solana/subscription';
	import { isSimMode } from '$lib/dev/sim';
	import WalletModal from '../components/WalletModal.svelte';

	let { children } = $props();

	// Only /arena and /live boot the live data layer (WebSocket
	// subscriptions). The other routes stay static and fetch round
	// history over REST themselves, so casual visitors cost no RPC.
	function pathNeedsLive(path: string): boolean {
		return path.startsWith('/arena') || path.startsWith('/live');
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

		// Dev builds only: `?sim=1` swaps the live subscription for a fake
		// round with a bot entry every 10 seconds. The static DEV check
		// lets the bundler drop the simulator chunk from production builds.
		if (import.meta.env.DEV && isSimMode(url)) {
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
				const [
					{ bootstrapLive },
					{ historyStore }
				] = await Promise.all([
					import('$lib/solana/subscription'),
					import('$lib/stores/history')
				]);

				if (cancelled) return;

				void historyStore.load();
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
