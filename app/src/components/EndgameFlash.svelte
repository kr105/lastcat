<script lang="ts">
	import { secondsLeft, inGracePeriod } from '$lib/stores/clock';
	import { isActive, deadline } from '$lib/stores/game';
	import { playHeartbeat } from '$lib/utils/tick';

	// Triggers once per whole second when the timer is in the danger
	// band (1..5 inclusive). Plays a heartbeat and flashes the screen.
	// Mounted at the page level so the flash covers the whole viewport
	// without affecting layout. Pointer-events: none so the StickyCTA
	// underneath stays clickable through the flash.

	let lastBeatSec = -1;
	let pulse = $state(0); // increments per beat to retrigger the CSS animation

	let inDanger = $derived.by(() => {
		if (!$isActive) return false;
		if ($deadline === 0) return false;
		if ($inGracePeriod) return false;
		return $secondsLeft > 0 && $secondsLeft <= 5;
	});

	$effect(() => {
		if (!inDanger) {
			lastBeatSec = -1;
			return;
		}
		const whole = Math.ceil($secondsLeft);
		if (whole === lastBeatSec) return;
		lastBeatSec = whole;
		pulse++;
		playHeartbeat();
	});
</script>

{#if inDanger}
	<div class="flash" aria-hidden="true" data-pulse={pulse}></div>
	<div class="vignette" aria-hidden="true"></div>
{/if}

<style>
	.flash {
		position: fixed;
		inset: 0;
		background: radial-gradient(
			ellipse at center,
			rgba(239, 68, 68, 0) 0%,
			rgba(239, 68, 68, 0) 40%,
			rgba(239, 68, 68, 0.25) 100%
		);
		pointer-events: none;
		z-index: 9000;
		animation: flash-beat 0.6s ease-out;
	}

	/* Re-trigger the animation when data-pulse flips. Each new heartbeat
	   bumps the attribute so Svelte rewrites the DOM and the keyframe
	   restarts. */
	.flash[data-pulse] {
		animation: flash-beat 0.6s ease-out;
	}

	.vignette {
		position: fixed;
		inset: 0;
		pointer-events: none;
		z-index: 8999;
		box-shadow: inset 0 0 200px rgba(239, 68, 68, 0.45);
		animation: vignette-pulse 1s ease-in-out infinite;
	}

	@keyframes flash-beat {
		0% {
			opacity: 0;
		}
		15% {
			opacity: 1;
		}
		100% {
			opacity: 0;
		}
	}

	@keyframes vignette-pulse {
		0%, 100% { opacity: 0.55; }
		50% { opacity: 1; }
	}

	@media (prefers-reduced-motion: reduce) {
		.flash, .vignette { animation: none; opacity: 0.4; }
	}
</style>
