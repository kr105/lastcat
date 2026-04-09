<script lang="ts">
	import { onMount } from 'svelte';
	import { audioUnlocked, unlockAudio } from '$lib/utils/tick';
	import { isActive } from '$lib/stores/game';
	import { secondsLeft } from '$lib/stores/clock';

	let dismissed = $state(false);
	// Only nudge the user to unmute when there's actually a live countdown
	// to listen to — i.e. round is active and hasn't expired yet.
	let roundLive = $derived($isActive && $secondsLeft > 0);
	let visible = $derived(!$audioUnlocked && !dismissed && roundLive);

	onMount(() => {
		// Any user gesture anywhere on the page also unlocks audio.
		const onGesture = () => {
			if (unlockAudio()) {
				dismissed = true;
				cleanup();
			}
		};
		const cleanup = () => {
			window.removeEventListener('pointerdown', onGesture);
			window.removeEventListener('keydown', onGesture);
			window.removeEventListener('touchstart', onGesture);
		};
		window.addEventListener('pointerdown', onGesture, { passive: true });
		window.addEventListener('keydown', onGesture);
		window.addEventListener('touchstart', onGesture, { passive: true });
		return cleanup;
	});

	function handleClick() {
		unlockAudio();
		dismissed = true;
	}

	function handleKey(e: KeyboardEvent) {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			handleClick();
		}
	}
</script>

{#if visible}
	<div
		class="audio-prompt"
		role="button"
		tabindex="0"
		onclick={handleClick}
		onkeydown={handleKey}
		aria-label="Enable sound effects"
	>
		<div class="icon-wrap">
			<span class="speaker">🔊</span>
			<span class="ping"></span>
			<span class="ping delay"></span>
		</div>
		<div class="text">
			<div class="title">Tap to unmute</div>
			<div class="subtitle">Hear the countdown tick down to zero</div>
		</div>
	</div>
{/if}

<style>
	.audio-prompt {
		position: fixed;
		left: 50%;
		/* Sit just above the StickyCTA. The CTA is ~78px tall + 24px bottom
		   padding = ~102px from viewport bottom. We anchor with calc so
		   tweaking either value here only happens once. */
		bottom: calc(78px + 24px + 8px);
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 12px 20px 12px 16px;
		background: linear-gradient(135deg, rgba(20, 25, 40, 0.95), rgba(15, 18, 30, 0.95));
		border: 1px solid var(--accent-cyan, #00e5ff);
		border-radius: 999px;
		backdrop-filter: blur(12px);
		-webkit-backdrop-filter: blur(12px);
		box-shadow:
			0 0 24px rgba(0, 229, 255, 0.35),
			0 8px 32px rgba(0, 0, 0, 0.5);
		cursor: pointer;
		z-index: 9999;
		animation: slideUp 0.4s ease-out, glowPulse 2.4s ease-in-out infinite;
		user-select: none;
		color: #fff;
	}

	.audio-prompt:hover {
		transform: translateX(-50%) scale(1.04);
		transition: transform 0.18s ease;
	}

	.icon-wrap {
		position: relative;
		width: 36px;
		height: 36px;
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}

	.speaker {
		font-size: 22px;
		animation: wiggle 1.2s ease-in-out infinite;
		z-index: 1;
	}

	.ping {
		position: absolute;
		inset: 0;
		border: 2px solid var(--accent-cyan, #00e5ff);
		border-radius: 50%;
		animation: ping 1.6s ease-out infinite;
		opacity: 0;
	}

	.ping.delay {
		animation-delay: 0.8s;
	}

	.text {
		display: flex;
		flex-direction: column;
		line-height: 1.2;
	}

	.title {
		font-size: 14px;
		font-weight: 700;
		color: var(--accent-cyan, #00e5ff);
		letter-spacing: 0.3px;
	}

	.subtitle {
		font-size: 11px;
		font-weight: 500;
		opacity: 0.75;
		margin-top: 2px;
	}

	@keyframes slideUp {
		from {
			opacity: 0;
			transform: translate(-50%, 20px);
		}
		to {
			opacity: 1;
			transform: translate(-50%, 0);
		}
	}

	@keyframes glowPulse {
		0%, 100% {
			box-shadow:
				0 0 20px rgba(0, 229, 255, 0.3),
				0 8px 32px rgba(0, 0, 0, 0.5);
		}
		50% {
			box-shadow:
				0 0 36px rgba(0, 229, 255, 0.6),
				0 8px 32px rgba(0, 0, 0, 0.5);
		}
	}

	@keyframes wiggle {
		0%, 100% { transform: rotate(0deg); }
		25% { transform: rotate(-10deg); }
		75% { transform: rotate(10deg); }
	}

	@keyframes ping {
		0% {
			opacity: 0.8;
			transform: scale(0.6);
		}
		100% {
			opacity: 0;
			transform: scale(1.8);
		}
	}

	@media (max-width: 640px) {
		.audio-prompt {
			bottom: calc(70px + 20px + 8px);
			padding: 10px 16px 10px 12px;
			gap: 10px;
		}
		.title { font-size: 13px; }
		.subtitle { font-size: 10px; }
	}
</style>
