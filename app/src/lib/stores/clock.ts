import { writable, derived } from 'svelte/store';
import { deadline, isActive } from './game';
import type { TimerUrgency } from '$lib/types';

interface ClockState {
	now: number; // local wall-clock time (unix seconds, fractional)
}

function createClockStore() {
	const { subscribe, set } = writable<ClockState>({ now: Date.now() / 1000 });

	// Use setInterval rather than requestAnimationFrame so the clock keeps
	// advancing when the tab is hidden. RAF is paused on inactive tabs, which
	// would freeze the countdown (and silence the tick/tock audio). setInterval
	// is throttled to ~1Hz in background tabs, still enough to cross whole
	// seconds and fire ticks. 50ms (~20fps) is plenty smooth when visible.
	let intervalId: ReturnType<typeof setInterval> | null = null;

	function tick() {
		set({ now: Date.now() / 1000 });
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

// True while the local countdown has hit zero but the round is still
// active on-chain. Covers skew between local time and the Solana clock,
// and the window between a last-second enter_round landing and its new
// deadline reaching us over the WS. Entry depends on the local clock;
// exit follows on-chain state (a new deadline, or isActive turning false
// once claim_pot lands), and the winner reveal waits for `RoundWon`.
export const inGracePeriod = derived(
	[isActive, deadline, secondsLeft],
	([$isActive, $deadline, $secondsLeft]) =>
		$isActive && $deadline > 0 && $secondsLeft === 0,
);
