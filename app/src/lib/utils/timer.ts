import { BASE_TIME_EXTENSION, MIN_TIME_EXTENSION, DECAY_RATE_BPS } from '$lib/solana/constants';

export function calcTimeExtension(entries: number): number {
	if (entries >= 150) return MIN_TIME_EXTENSION;
	let result = BASE_TIME_EXTENSION;
	const multiplier = 10000 - DECAY_RATE_BPS;
	for (let i = 0; i < entries; i++) {
		result = Math.floor((result * multiplier) / 10000);
	}
	return Math.max(MIN_TIME_EXTENSION, result);
}

export function timerPressurePercent(entries: number): number {
	const current = calcTimeExtension(entries);
	return Math.round(((BASE_TIME_EXTENSION - current) / (BASE_TIME_EXTENSION - MIN_TIME_EXTENSION)) * 100);
}
