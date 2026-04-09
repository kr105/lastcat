<script lang="ts">
	import { onMount } from 'svelte';

	let { active = false } = $props();

	interface Piece {
		id: number;
		x: number;
		color: string;
		delay: number;
		duration: number;
		sway: number;
	}

	let pieces = $state<Piece[]>([]);

	$effect(() => {
		if (active) {
			const colors = ['#facc15', '#67e8f9', '#f87171', '#4ade80', '#fb923c', '#a78bfa'];
			pieces = Array.from({ length: 40 }, (_, i) => ({
				id: i,
				x: Math.random() * 100,
				color: colors[Math.floor(Math.random() * colors.length)],
				delay: Math.random() * 2,
				duration: 2 + Math.random() * 3,
				sway: (Math.random() - 0.5) * 60,
			}));
		} else {
			pieces = [];
		}
	});
</script>

{#if active}
	<div class="confetti-container">
		{#each pieces as piece (piece.id)}
			<div
				class="confetti-piece"
				style="
					left: {piece.x}%;
					background: {piece.color};
					animation-delay: {piece.delay}s;
					animation-duration: {piece.duration}s;
					--sway: {piece.sway}px;
				"
			></div>
		{/each}
	</div>
{/if}

<style>
	.confetti-container {
		position: fixed;
		inset: 0;
		pointer-events: none;
		z-index: 300;
		overflow: hidden;
	}

	.confetti-piece {
		position: absolute;
		top: -10px;
		width: 10px;
		height: 10px;
		border-radius: 2px;
		animation: confettiDrop linear forwards;
	}

	@keyframes confettiDrop {
		0% {
			transform: translateY(-10vh) translateX(0) rotate(0deg);
			opacity: 1;
		}
		100% {
			transform: translateY(110vh) translateX(var(--sway)) rotate(720deg);
			opacity: 0;
		}
	}
</style>
