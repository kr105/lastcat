import { writable, derived } from 'svelte/store';
import { deadline, isActive } from './game';
import type { TimerUrgency } from '$lib/types';

interface ClockState {
	now: number;    // calibrated current time (unix seconds)
	offset: number; // chain time - local time (ms)
}

function createClockStore() {
	const { subscribe, update } = writable<ClockState>({
		now: Date.now() / 1000,
		offset: 0,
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

// True while our local countdown has hit zero but the round is still
// active on-chain. Covers both clock-skew between local time and the
// Solana slot clock, and the latency window between a last-second
// enter_round landing and the new deadline reaching us over the WS.
//
// Critically, this is a *derived* — not a writable with a setTimeout.
// Any writable/timeout scheme is vulnerable to different clients
// racing differently (one fires at +5s with stale WS state, another
// at +5.1s with fresh state, and they disagree on who won). By
// deriving from on-chain state, every client enters and exits the
// grace at exactly the same transition and the authoritative reveal
// waits for the canonical `RoundWon` event via the log subscription.
export const inGracePeriod = derived(
	[isActive, deadline, secondsLeft],
	([$isActive, $deadline, $secondsLeft]) =>
		$isActive && $deadline > 0 && $secondsLeft === 0,
);
