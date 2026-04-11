<script lang="ts">
	import { secondsLeft, timerUrgency, inGracePeriod } from '$lib/stores/clock';
	import { isActive, deadline, round, entryCount } from '$lib/stores/game';
	import { uniquePlayerCount } from '$lib/stores/feed';
	import { formatTimer } from '$lib/utils/format';
	import { playTick } from '$lib/utils/tick';
	import {
		TICK_NORMAL_FROM,
		TICK_NORMAL_TO,
		TICK_URGENT_FROM,
		TICK_URGENT_TO,
	} from '$lib/solana/constants';

	let displayTime = $derived(formatTimer($secondsLeft));
	let waiting = $derived($isActive && $deadline === 0);
	// Show the timer block whenever the round is active — either ticking
	// down (`secondsLeft > 0`), waiting for the first entry
	// (`deadline === 0`, which makes `secondsLeft === -1`), or in the
	// post-zero grace window where we're holding off the round-end
	// reveal to see if a late entry extended the deadline. Previously
	// the waiting state was hidden entirely, which left the page blank
	// between rounds.
	let visible = $derived(
		$isActive && (waiting || $secondsLeft > 0 || $inGracePeriod)
	);

	let subtitle: string = $derived.by(() => {
		if ($inGracePeriod) return 'Waiting for network confirmation...';
		if (waiting) return 'Waiting for first entry...';
		if ($timerUrgency === 'expired') return "Time's up!";
		if ($timerUrgency === 'critical') return 'FINAL SECONDS!';
		if ($timerUrgency === 'warning') return 'Running low...';
		return 'Until someone wins';
	});

	let colorClass: string = $derived.by(() => {
		// During grace the clock is paused at 00:00 waiting on chain
		// state. Render it in cyan to signal "neutral / hold" instead of
		// the red "critical" tone the countdown just left.
		if ($inGracePeriod) return 'timer-cyan';
		if ($timerUrgency === 'warning') return 'timer-orange';
		if ($timerUrgency === 'critical' || $timerUrgency === 'expired') return 'timer-red';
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
			<span class="text-cyan">{$uniquePlayerCount}</span> {$uniquePlayerCount === 1 ? 'player' : 'players'}
			<span class="entries-suffix mono">· {$entryCount} {$entryCount === 1 ? 'entry' : 'entries'}</span>
		</span>
	</div>
	<div
		class="timer-glow"
		class:glow-cyan={$timerUrgency === 'safe'}
		class:glow-orange={$timerUrgency === 'warning'}
		class:glow-red={$timerUrgency === 'critical' || $timerUrgency === 'expired'}
	></div>

	<div
		class="timer-display mono {colorClass}"
		class:animate-shake={$timerUrgency === 'critical' && $secondsLeft > 0}
		class:grace={$inGracePeriod}
	>
		{#if $timerUrgency === 'critical' && $secondsLeft > 0}
			<div class="pulse-ring"></div>
			<div class="pulse-ring delay"></div>
		{/if}
		{#if waiting}
			<span class="timer-waiting">--:--</span>
		{:else}
			{displayTime}
		{/if}
	</div>

	{#if $inGracePeriod}
		<div class="grace-spinner-row" aria-hidden="true">
			<span class="grace-spinner"></span>
		</div>
	{/if}

	<div class="timer-subtitle {colorClass}">
		{subtitle}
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

	.entries-suffix {
		margin-left: 6px;
		color: var(--text-muted);
		font-weight: 500;
		text-transform: none;
		letter-spacing: 0.2px;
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

	/* During the post-zero grace window we freeze the timer at 00:00
	   and dim it slightly so the user perceives a pause, not a crash. */
	.timer-display.grace {
		opacity: 0.55;
	}

	.grace-spinner-row {
		display: flex;
		justify-content: center;
		margin-top: 10px;
	}

	.grace-spinner {
		display: inline-block;
		width: 14px;
		height: 14px;
		border: 2px solid var(--accent-cyan);
		border-top-color: transparent;
		border-radius: 50%;
		animation: grace-spin 0.85s linear infinite;
	}

	@keyframes grace-spin {
		to { transform: rotate(360deg); }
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
