<script lang="ts">
	import { secondsLeft, timerUrgency } from '$lib/stores/clock';
	import { isActive, deadline, round, entryCount } from '$lib/stores/game';
	import { formatTimer } from '$lib/utils/format';
	import { playTick } from '$lib/utils/tick';
	import {
		TICK_NORMAL_FROM,
		TICK_NORMAL_TO,
		TICK_URGENT_FROM,
		TICK_URGENT_TO,
	} from '$lib/solana/constants';

	let urgency = $derived($timerUrgency);
	let displayTime = $derived(formatTimer($secondsLeft));
	let showSubMs = $derived($secondsLeft > 0 && $secondsLeft < 60);
	let waiting = $derived($isActive && $deadline === 0);
	// Hide the entire timer block when the round is over — RoundOverBanner
	// takes over from there.
	let visible = $derived($isActive && $secondsLeft > 0);

	let subtitle = $derived(() => {
		if (waiting) return 'Waiting for first entry...';
		if (urgency === 'expired') return "Time's up!";
		if (urgency === 'critical') return 'FINAL SECONDS!';
		if (urgency === 'warning') return 'Running low...';
		return 'Until someone wins';
	});

	let colorClass = $derived(() => {
		if (urgency === 'critical') return 'timer-red';
		if (urgency === 'warning') return 'timer-orange';
		if (urgency === 'expired') return 'timer-red';
		return 'timer-cyan';
	});

	// Tick/tock audio: 1Hz between 11–30s, 2Hz urgent between 1–10s.
	let lastWhole = -1;
	let tickToggle = false;
	let urgentTimeout: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		const s = $secondsLeft;
		const active = $isActive;
		if (!active || s <= 0) {
			lastWhole = -1;
			if (urgentTimeout) {
				clearTimeout(urgentTimeout);
				urgentTimeout = null;
			}
			return;
		}
		const whole = Math.ceil(s);
		if (whole === lastWhole) return;
		lastWhole = whole;

		if (whole >= TICK_NORMAL_TO && whole <= TICK_NORMAL_FROM) {
			playTick({ high: tickToggle });
			tickToggle = !tickToggle;
		} else if (whole >= TICK_URGENT_TO && whole <= TICK_URGENT_FROM) {
			playTick({ high: tickToggle, urgent: true });
			tickToggle = !tickToggle;
			if (urgentTimeout) clearTimeout(urgentTimeout);
			urgentTimeout = setTimeout(() => {
				playTick({ high: tickToggle, urgent: true });
				tickToggle = !tickToggle;
				urgentTimeout = null;
			}, 500);
		}
	});

	$effect(() => {
		return () => {
			if (urgentTimeout) clearTimeout(urgentTimeout);
		};
	});
</script>

{#if visible}
<div class="timer-container">
	<div class="round-meta mono">
		<span class="round-pill">ROUND <span class="text-gold">#{$round}</span></span>
		<span class="meta-sep" aria-hidden="true">·</span>
		<span class="players-pill">
			<span class="text-cyan">{$entryCount}</span> {$entryCount === 1 ? 'player' : 'players'}
		</span>
	</div>
	<div
		class="timer-glow"
		class:glow-cyan={urgency === 'safe'}
		class:glow-orange={urgency === 'warning'}
		class:glow-red={urgency === 'critical' || urgency === 'expired'}
	></div>

	<div
		class="timer-display mono {colorClass()}"
		class:animate-shake={urgency === 'critical' && $secondsLeft > 0}
	>
		{#if urgency === 'critical' && $secondsLeft > 0}
			<div class="pulse-ring"></div>
			<div class="pulse-ring delay"></div>
		{/if}
		{#if waiting}
			<span class="timer-waiting">--:--</span>
		{:else}
			{displayTime}
		{/if}
	</div>

	<div class="timer-subtitle {colorClass()}">
		{subtitle()}
	</div>
</div>
{/if}

<style>
	.timer-container {
		position: relative;
		text-align: center;
		padding: 32px 24px 24px;
	}

	.round-meta {
		display: flex;
		justify-content: center;
		align-items: center;
		gap: 10px;
		font-size: 12px;
		font-weight: 600;
		letter-spacing: 0.6px;
		color: var(--text-muted);
		margin-bottom: 12px;
		text-transform: uppercase;
	}

	.meta-sep {
		opacity: 0.5;
	}

	.timer-glow {
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		width: 300px;
		height: 300px;
		border-radius: 50%;
		filter: blur(80px);
		opacity: 0.15;
		pointer-events: none;
		transition: background 0.5s;
	}

	.glow-cyan { background: var(--accent-cyan); }
	.glow-orange { background: var(--warning-orange); }
	.glow-red { background: var(--critical-red); }

	.pulse-ring {
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		width: 200px;
		height: 200px;
		border: 2px solid var(--critical-red);
		border-radius: 50%;
		animation: pulseRing 1.5s ease-out infinite;
		pointer-events: none;
	}

	.pulse-ring.delay {
		animation-delay: 0.75s;
	}

	.timer-display {
		font-size: 72px;
		font-weight: 700;
		letter-spacing: 4px;
		position: relative;
		z-index: 1;
		transition: color 0.3s;
	}

	.timer-waiting {
		opacity: 0.4;
	}

	.timer-cyan { color: var(--accent-cyan); }
	.timer-orange { color: var(--warning-orange); }
	.timer-red { color: var(--critical-red); }

	.timer-subtitle {
		font-size: 14px;
		font-weight: 500;
		margin-top: 8px;
		position: relative;
		z-index: 1;
		opacity: 0.8;
	}

	@media (max-width: 640px) {
		.timer-display {
			font-size: 48px;
		}
	}
</style>
