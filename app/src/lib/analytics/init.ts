/**
 * Client-side analytics init (PostHog only).
 *
 * Called once from +layout.svelte onMount. Guards on the env var so
 * the bundle still works without the key set (local dev, screenshot
 * takes, etc.) — analytics just silently no-ops.
 *
 *   VITE_POSTHOG_KEY   — PostHog project key (pub-safe, goes in bundle)
 *   VITE_POSTHOG_HOST  — defaults to https://us.i.posthog.com
 *
 * PostHog handles both product analytics AND error tracking: its
 * `capture_exceptions` flag hooks window.onerror and unhandled
 * rejections and groups them in the Error Tracking dashboard.
 */

let initialized = false;

export async function initAnalytics(): Promise<void> {
	if (typeof window === "undefined") return;
	if (initialized) return;
	initialized = true;

	const phKey = import.meta.env.VITE_POSTHOG_KEY;
	if (!phKey) return;

	try {
		const { default: posthog } = await import("posthog-js");
		posthog.init(phKey, {
			api_host:
				import.meta.env.VITE_POSTHOG_HOST ?? "https://us.i.posthog.com",
			// Autocapture catches every click on a rendered element —
			// great for "which buttons do users hit" without adding an
			// event for each one. Custom events in events.ts cover the
			// conversion funnel on top of that.
			autocapture: true,
			capture_pageview: true,
			capture_pageleave: true,
			// Capture unhandled JS errors + promise rejections and send
			// them to PostHog's Error Tracking view.
			capture_exceptions: true,
			// Keep anonymous by default: we don't identify users by
			// wallet address (they're already public on-chain, but
			// tying session → address here would look creepy).
			person_profiles: "identified_only",
			// Session replay off for the beta — re-enable later if we
			// need to debug a specific UX problem. Stores a lot of
			// data per session and inflates the free tier fast.
			disable_session_recording: true,
			loaded: (ph) => {
				if (import.meta.env.DEV) {
					ph.debug();
				}
			},
		});
	} catch (err) {
		console.warn("PostHog init failed:", err);
	}
}
