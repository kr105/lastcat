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

// Heartbeat thump used in the final seconds. Two close low pulses
// (lub-dub) per call, sine wave so it feels physical instead of arcadey.
// Caller is responsible for cadence; one call per second is the
// intended use.
export function playHeartbeat() {
	const c = getCtx();
	if (!c) return;
	if (c.state === 'suspended') c.resume().catch(() => {});

	const now = c.currentTime;
	const beats: Array<{ f: number; t: number; peak: number; dur: number }> = [
		{ f: 90, t: 0.00, peak: 0.55, dur: 0.16 },
		{ f: 70, t: 0.18, peak: 0.42, dur: 0.20 },
	];
	for (const b of beats) {
		const osc = c.createOscillator();
		const gain = c.createGain();
		osc.type = 'sine';
		osc.frequency.setValueAtTime(b.f, now + b.t);
		gain.gain.setValueAtTime(0, now + b.t);
		gain.gain.linearRampToValueAtTime(b.peak, now + b.t + 0.012);
		gain.gain.exponentialRampToValueAtTime(0.0001, now + b.t + b.dur);
		osc.connect(gain);
		gain.connect(c.destination);
		osc.start(now + b.t);
		osc.stop(now + b.t + b.dur + 0.02);
	}
}

// Tone derived deterministically from a Solana pubkey, played when
// that player's entry hits the live feed. Same wallet always sounds
// the same, so the stream becomes recognizable to repeat watchers.
// Uses a pentatonic scale so any combination is consonant.
const ENTRY_SCALE = [392, 440, 523, 587, 659, 784, 880, 1047]; // G4..C6 pentatonic
export function playEntryChime(pubkeyB58: string) {
	const c = getCtx();
	if (!c) return;
	if (c.state === 'suspended') c.resume().catch(() => {});
	if (!pubkeyB58) return;

	let h = 0;
	for (let i = 0; i < pubkeyB58.length; i++) {
		h = ((h << 5) - h + pubkeyB58.charCodeAt(i)) | 0;
	}
	const idx = Math.abs(h) % ENTRY_SCALE.length;
	const harmonic = ENTRY_SCALE[idx];
	const overtone = ENTRY_SCALE[(idx + 2) % ENTRY_SCALE.length];

	const now = c.currentTime;
	const playTone = (freq: number, delay: number, peak: number, dur: number) => {
		const osc = c.createOscillator();
		const gain = c.createGain();
		osc.type = 'triangle';
		osc.frequency.setValueAtTime(freq, now + delay);
		gain.gain.setValueAtTime(0, now + delay);
		gain.gain.linearRampToValueAtTime(peak, now + delay + 0.008);
		gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
		osc.connect(gain);
		gain.connect(c.destination);
		osc.start(now + delay);
		osc.stop(now + delay + dur + 0.02);
	};
	playTone(harmonic, 0, 0.18, 0.28);
	playTone(overtone, 0.06, 0.10, 0.22);
}

// Loud multi-beep alarm used when someone steals the Last Cat spot
// from the connected wallet. Deliberately longer and more aggressive
// than playTick so it cuts through whatever the user is doing. Two
// sweeps of three descending square tones, ~1s total.
export function playDethroneAlarm() {
	const c = getCtx();
	if (!c) return;
	if (c.state === 'suspended') c.resume().catch(() => {});

	const now = c.currentTime;
	const beats: Array<{ f: number; t: number }> = [
		{ f: 1800, t: 0.00 },
		{ f: 1400, t: 0.14 },
		{ f: 1000, t: 0.28 },
		{ f: 1800, t: 0.50 },
		{ f: 1400, t: 0.64 },
		{ f: 1000, t: 0.78 },
	];

	for (const b of beats) {
		const osc = c.createOscillator();
		const gain = c.createGain();
		osc.type = 'square';
		osc.frequency.setValueAtTime(b.f, now + b.t);
		gain.gain.setValueAtTime(0, now + b.t);
		gain.gain.linearRampToValueAtTime(0.35, now + b.t + 0.005);
		gain.gain.exponentialRampToValueAtTime(0.0001, now + b.t + 0.11);
		osc.connect(gain);
		gain.connect(c.destination);
		osc.start(now + b.t);
		osc.stop(now + b.t + 0.13);
	}
}
