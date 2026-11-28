/**
 * Typed analytics event names + a thin wrapper around PostHog's
 * `capture` call. Using a union type instead of free strings keeps
 * the dashboard clean (no typos, no fork of "wallet-connect" vs
 * "wallet_connect_click") and makes it easy to find every callsite
 * when an event is renamed or retired.
 *
 * The PostHog instance is handed over by init.ts once it has loaded.
 * Events tracked before that are buffered (bounded) and flushed on
 * attach; if analytics is disabled (no key, or init failed) the buffer
 * is dropped and later calls no-op.
 */

export type AnalyticsEvent =
	// Wallet lifecycle
	| "wallet_connect_click"
	| "wallet_connected"
	| "wallet_disconnect"
	| "wallet_address_copied"
	// Core gameplay
	| "enter_round_click"
	| "enter_round_submitted"
	| "enter_round_failed"
	// Outbound clicks
	| "trade_link_click"
	| "contract_address_copied"
	| "footer_link_click"
	| "share_clicked"
	// Landing
	| "landing_play_click"
	// Meta
	| "round_end_screen_shown"
	| "round_end_screen_dismissed"
	| "dethrone_alert_shown"
	| "dethrone_reclaim_click"
	| "insufficient_funds_click"
	| "share_card_download"
	| "share_card_copy"
	| "share_card_x";

type EventProps = Record<string, string | number | boolean | null | undefined>;

export interface AnalyticsClient {
	capture: (event: string, props?: EventProps) => unknown;
}

const MAX_PENDING = 50;

let client: AnalyticsClient | null = null;
let disabled = false;
let pending: Array<[AnalyticsEvent, EventProps | undefined]> = [];

function send(c: AnalyticsClient, event: AnalyticsEvent, props?: EventProps): void {
	try {
		c.capture(event, props);
	} catch {
		// Analytics must never break gameplay.
	}
}

/** Called by init.ts once PostHog is initialized. Flushes buffered events. */
export function attachAnalytics(c: AnalyticsClient): void {
	client = c;
	const queued = pending;
	pending = [];
	for (const [event, props] of queued) send(c, event, props);
}

/** Called by init.ts when analytics will not load (no key, or init failed). */
export function disableAnalytics(): void {
	disabled = true;
	pending = [];
}

/** Send an event to PostHog, buffering it if init has not finished yet. */
export function track(event: AnalyticsEvent, props?: EventProps): void {
	if (client) {
		send(client, event, props);
		return;
	}
	if (disabled || pending.length >= MAX_PENDING) return;
	pending.push([event, props]);
}
