/**
 * Typed analytics event names + a thin wrapper around PostHog's
 * `capture` call. Using a union type instead of free strings keeps
 * the dashboard clean (no typos, no fork of "wallet-connect" vs
 * "wallet_connect_click") and makes it easy to find every callsite
 * when we want to deprecate or rename an event.
 *
 * All events are fire-and-forget: any failure (PostHog not loaded,
 * ad-blocker, SSR context) silently no-ops.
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

/**
 * Send an event to PostHog. Safe to call from anywhere, including
 * SSR (no-op) and before analytics init (queued internally).
 */
export function track(event: AnalyticsEvent, props?: EventProps): void {
	if (typeof window === "undefined") return;
	// Dynamic require so we never pull posthog-js into the SSR bundle.
	// posthog-js attaches itself to `window.posthog` on init, so we can
	// safely read it without another dynamic import on every event.
	const ph = (window as unknown as { posthog?: { capture: (e: string, p?: EventProps) => void } }).posthog;
	if (!ph || typeof ph.capture !== "function") return;
	try {
		ph.capture(event, props);
	} catch {
		// ad-blocker, network error, etc. — swallow.
	}
}
