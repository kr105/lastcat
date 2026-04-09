<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';

	let { children } = $props();

	onMount(() => {
		// Buffer polyfill for Solana libs
		if (typeof globalThis.Buffer === 'undefined') {
			import('buffer').then(({ Buffer }) => {
				globalThis.Buffer = Buffer;
			});
		}
	});
</script>

{@render children()}
