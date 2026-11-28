/**
 * Client-side analytics init (PostHog only).
 *
 * Called once from +layout.svelte onMount. Guards on the env var so
 * the bundle still works without the key set (local dev, screenshot
 * takes, etc.); analytics then no-ops.
 *
 *   VITE_POSTHOG_KEY:  PostHog project key (pub-safe, goes in bundle)
 *   VITE_POSTHOG_HOST: defaults to https://us.i.posthog.com
 *
 * PostHog handles both product analytics and error tracking: its
 * `capture_exceptions` flag hooks window.onerror and unhandled
 * rejections and groups them in the Error Tracking dashboard.
 *
 * Once initialized, the instance is handed to events.ts so `track()`
 * calls reach it (the npm build of posthog-js does not set
 * `window.posthog`).
 */

import { attachAnalytics, disableAnalytics } from "./events";

let initialized = false;

export async function initAnalytics(): Promise<void> {
	if (typeof window === "undefined") return;
	if (initialized) return;
	initialized = true;

	const phKey = import.meta.env.VITE_POSTHOG_KEY;
	if (!phKey) {
		disableAnalytics();
		return;
	}

	try {
		const { default: posthog } = await import("posthog-js");
		posthog.init(phKey, {
			api_host:
				import.meta.env.VITE_POSTHOG_HOST ?? "https://us.i.posthog.com",
			// Autocapture catches every click on a rendered element,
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
			// Session replay off: it stores a lot of data per session
			// and inflates the free tier fast. Enable it only to debug
			// a specific UX problem.
			disable_session_recording: true,
			loaded: (ph) => {
				if (import.meta.env.DEV) {
					ph.debug();
				}
			},
		});
		attachAnalytics(posthog);
	} catch (err) {
		disableAnalytics();
		console.warn("PostHog init failed:", err);
	}
}
