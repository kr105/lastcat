// Synthesized tick/tock sounds via WebAudio. No assets required.

import { writable } from 'svelte/store';

let ctx: AudioContext | null = null;

export const audioUnlocked = writable(false);

function getCtx(): AudioContext | null {
	if (typeof window === 'undefined') return null;
	if (!ctx) {
		try {
			const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
			ctx = new AC();
		} catch {
			return null;
		}
	}
	return ctx;
}

// Must be called from a user gesture handler (click/keydown/touch).
// Resumes the AudioContext and plays a near-silent blip to fully unlock
// audio playback under browser autoplay policies.
export function unlockAudio(): boolean {
	const c = getCtx();
	if (!c) return false;
	if (c.state === 'suspended') c.resume().catch(() => {});

	try {
		const now = c.currentTime;
		const osc = c.createOscillator();
		const gain = c.createGain();
		osc.frequency.setValueAtTime(440, now);
		gain.gain.setValueAtTime(0.0001, now);
		osc.connect(gain);
		gain.connect(c.destination);
		osc.start(now);
		osc.stop(now + 0.02);
	} catch {
		return false;
	}

	audioUnlocked.set(true);
	return true;
}

interface TickOpts {
	high?: boolean;   // alternate "tick" vs "tock" pitch
	urgent?: boolean; // sharper, brighter tone for the final 10s
}

export function playTick(opts: TickOpts = {}) {
	const c = getCtx();
	if (!c) return;
	if (c.state === 'suspended') c.resume().catch(() => {});

	const now = c.currentTime;
	const osc = c.createOscillator();
	const gain = c.createGain();

	const freq = opts.urgent
		? (opts.high ? 1500 : 1100)
		: (opts.high ? 1000 : 650);
	const dur = opts.urgent ? 0.05 : 0.07;
	const peak = opts.urgent ? 0.28 : 0.16;

	osc.type = 'square';
	osc.frequency.setValueAtTime(freq, now);

	gain.gain.setValueAtTime(0, now);
	gain.gain.linearRampToValueAtTime(peak, now + 0.004);
	gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

	osc.connect(gain);
	gain.connect(c.destination);
	osc.start(now);
	osc.stop(now + dur + 0.02);
}
