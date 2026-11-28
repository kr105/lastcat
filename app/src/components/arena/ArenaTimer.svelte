<script lang="ts">
	import { secondsLeft, timerUrgency, inGracePeriod } from '$lib/stores/clock';
	import { isActive, deadline } from '$lib/stores/game';
	import { formatTimer } from '$lib/utils/format';
	import { playTick } from '$lib/utils/tick';
	import {
		TICK_NORMAL_FROM,
		TICK_NORMAL_TO,
		TICK_URGENT_FROM,
		TICK_URGENT_TO,
	} from '$lib/solana/constants';

	let waiting = $derived($isActive && $deadline === 0);
	let visible = $derived($isActive && (waiting || $secondsLeft > 0 || $inGracePeriod));
	let displayTime = $derived(formatTimer($secondsLeft));

	let subtitle = $derived.by(() => {
		if ($inGracePeriod) return 'Waiting for network confirmation...';
		if (waiting) return 'Waiting for first entry...';
		if ($timerUrgency === 'expired') return "Time's up!";
		if ($timerUrgency === 'critical') return 'FINAL SECONDS!';
		if ($timerUrgency === 'warning') return 'Running low...';
		return 'Until someone wins';
	});

	let colorClass = $derived.by(() => {
		if ($inGracePeriod) return 'cyan';
		if ($timerUrgency === 'warning') return 'orange';
		if ($timerUrgency === 'critical' || $timerUrgency === 'expired') return 'red';
		return 'cyan';
	});

	// Tick/tock audio: one tick per second from 30s to 11s, two per
	// second from 10s to 1s.
	let lastWhole = -1;
	let tickToggle = false;
	let urgentTimeout: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		const s = $secondsLeft;
		const active = $isActive;
		if (!active || s <= 0) {
			lastWhole = -1;
			if (urgentTimeout) { clearTimeout(urgentTimeout); urgentTimeout = null; }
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

	$effect(() => () => {
		if (urgentTimeout) clearTimeout(urgentTimeout);
	});
</script>

{#if visible}
<div class="timer">
	<div class="value mono {colorClass}"
		class:shake={$timerUrgency === 'critical' && $secondsLeft > 0}
		class:grace={$inGracePeriod}
	>
		{#if $timerUrgency === 'critical' && $secondsLeft > 0}
			<div class="ring"></div>
			<div class="ring delay"></div>
		{/if}
		{#if waiting}
			<span class="waiting">--:--</span>
		{:else}
			{displayTime}
		{/if}
	</div>
	<div class="sub {colorClass}">{subtitle}</div>
</div>
{/if}

<style>
	.timer {
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 4px;
		padding: 4px 0;
	}
	.value {
		font-family: var(--font-numeral);
		font-size: 50px;
		font-weight: 700;
		letter-spacing: 0.5px;
		font-variant-numeric: lining-nums tabular-nums;
		position: relative;
		transition: color 0.3s;
	}
	.cyan { color: var(--accent-cyan); text-shadow: 0 0 28px currentColor; }
	.orange { color: var(--warning-orange); text-shadow: 0 0 28px currentColor; }
	.red { color: var(--critical-red); text-shadow: 0 0 28px currentColor; }
	.waiting { opacity: 0.4; }
	.grace { opacity: 0.55; }
	.shake { animation: shake 0.3s ease-in-out infinite; }
	.sub {
		font-size: 12px;
		font-weight: 500;
		opacity: 0.85;
	}
	.ring {
		position: absolute;
		top: 50%; left: 50%;
		transform: translate(-50%, -50%);
		width: 130px; height: 130px;
		border: 2px solid var(--critical-red);
		border-radius: 50%;
		animation: pulseRing 1.5s ease-out infinite;
		pointer-events: none;
	}
	.ring.delay { animation-delay: 0.75s; }
</style>
