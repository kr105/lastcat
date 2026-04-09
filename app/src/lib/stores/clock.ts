import { writable, derived } from 'svelte/store';
import { deadline, isActive } from './game';
import type { TimerUrgency } from '$lib/types';

interface ClockState {
	now: number;          // calibrated current time (unix seconds)
	offset: number;       // chain time - local time (ms)
	degraded: boolean;    // true if clock calibration failed
}

function createClockStore() {
	const { subscribe, set, update } = writable<ClockState>({
		now: Date.now() / 1000,
		offset: 0,
		degraded: false,
	});

	// Use setInterval rather than requestAnimationFrame so the clock keeps
	// advancing when the tab is hidden. RAF is paused on inactive tabs, which
	// would freeze the countdown (and silence the tick/tock audio). setInterval
	// is throttled to ~1Hz in background tabs — still enough to cross whole
	// seconds and fire ticks. 50ms (~20fps) is plenty smooth when visible.
	let intervalId: ReturnType<typeof setInterval> | null = null;

	function tick() {
		update((s) => ({
			...s,
			now: (Date.now() + s.offset) / 1000,
		}));
	}

	return {
		subscribe,

		start: () => {
			if (intervalId === null) {
				tick();
				intervalId = setInterval(tick, 50);
			}
		},

		stop: () => {
			if (intervalId !== null) {
				clearInterval(intervalId);
				intervalId = null;
			}
		},

		calibrate: (chainTimestampMs: number) => {
			update((s) => ({
				...s,
				offset: chainTimestampMs - Date.now(),
				degraded: false,
			}));
		},

		markDegraded: () => {
			update((s) => ({ ...s, degraded: true }));
		},
	};
}

export const clockStore = createClockStore();

// Seconds remaining on the countdown
export const secondsLeft = derived(
	[clockStore, deadline, isActive],
	([$clock, $deadline, $isActive]) => {
		if (!$isActive || $deadline === 0) return -1; // no active timer
		return Math.max(0, $deadline - $clock.now);
	}
);

// Timer urgency level
export const timerUrgency = derived(secondsLeft, ($s): TimerUrgency => {
	if ($s <= 0) return 'expired';
	if ($s < 15) return 'critical';
	if ($s < 60) return 'warning';
	return 'safe';
});
