<!--
	The /arena route: single-viewport game surface. Live wiring (WS,
	history load, balance polling) is bootstrapped by the root layout
	when the path matches `/arena`. This file is the visual shell only.
-->
<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { clockStore } from '$lib/stores/clock';

	onMount(() => {
		clockStore.start();
	});

	onDestroy(() => {
		clockStore.stop();
	});
</script>

<div class="arena">
	<p style="color: var(--text-muted); padding: 24px; text-align: center;">
		Arena scaffold. Layers will land here task by task.
	</p>
</div>

<style>
	.arena {
		min-height: 100vh;
		display: flex;
		flex-direction: column;
		background: var(--bg);
	}
</style>
