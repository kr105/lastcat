<script lang="ts">
	import '../app.css';
	import { onMount, onDestroy } from 'svelte';
	import type { LiveHandle } from '$lib/solana/subscription';

	let { children } = $props();
	let liveHandle: LiveHandle | null = null;

	onMount(async () => {
		// Buffer polyfill for Solana libs — must run before the Solana
		// connection is created, hence the await.
		if (typeof globalThis.Buffer === 'undefined') {
			const { Buffer } = await import('buffer');
			(globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
		}

		// Dynamic imports — the subscription module (and transitively
		// @solana/web3.js) must never run during SSR/prerender.
		//
		// We kick off all three independent work items in parallel and
		// only await enough to store the teardown handle. bootstrapLive
		// can take a while on flaky devnet RPC (the resilient fetch
		// retries 4× per target, twice), so serializing it behind the
		// wallet autoConnect or the history load would block both by
		// tens of seconds and visibly break the "already logged in"
		// UX that every other Solana dApp has.
		const [
			{ bootstrapLive },
			{ historyStore },
			{ walletStore }
		] = await Promise.all([
			import('$lib/solana/subscription'),
			import('$lib/stores/history'),
			import('$lib/stores/wallet')
		]);

		// Fire all three independently. Errors are handled inside each
		// module; we just don't want any one of them to block the others.
		walletStore.autoConnect().catch(() => {});
		historyStore.load().catch(() => {});
		bootstrapLive()
			.then((h) => {
				liveHandle = h;
			})
			.catch((err) => {
				console.error('bootstrapLive failed:', err);
			});

		// Analytics (PostHog). Loaded async via dynamic import so the
		// main bundle doesn't pay the cost when the key isn't set, and
		// failures (ad-blockers, ingest endpoints blocked) are silently
		// swallowed inside the module.
		import('$lib/analytics/init').then(({ initAnalytics }) => {
			initAnalytics().catch((err) => {
				console.warn('initAnalytics failed:', err);
			});
		});
	});

	onDestroy(() => {
		void liveHandle?.teardown();
	});
</script>

{@render children()}
