<script lang="ts">
	let { active = false } = $props();

	interface Piece {
		id: number;
		x: number;
		color: string;
		delay: number;
		duration: number;
		sway: number;
	}

	const COLORS = [
		'#facc15', '#67e8f9', '#f87171', '#4ade80', '#fb923c', '#a78bfa',
		'#f472b6', '#fde047', '#34d399', '#60a5fa', '#fb7185', '#c084fc',
	];
	const PIECE_COUNT = 120;

	let pieces = $state<Piece[]>([]);

	$effect(() => {
		if (!active) {
			pieces = [];
			return;
		}
		pieces = Array.from({ length: PIECE_COUNT }, (_, i) => ({
			id: i,
			x: Math.random() * 100,
			color: COLORS[Math.floor(Math.random() * COLORS.length)],
			delay: Math.random() * 2,
			duration: 2.5 + Math.random() * 3,
			sway: (Math.random() - 0.5) * 160,
		}));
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
		width: 12px;
		height: 12px;
		border-radius: 2px;
		animation-name: confettiDrop;
		animation-timing-function: linear;
		animation-iteration-count: 1;
		animation-fill-mode: forwards;
		box-shadow: 0 0 6px currentColor;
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
