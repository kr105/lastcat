// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	// Build-time env vars read by the app. All optional: see .env.example
	// and the fallbacks in src/lib/solana/constants.ts.
	interface ImportMetaEnv {
		readonly VITE_CLUSTER?: string;
		readonly VITE_RPC_URL?: string;
		readonly VITE_RPC_WS_URL?: string;
		readonly VITE_PROGRAM_ID?: string;
		readonly VITE_TOKEN_MINT?: string;
		readonly VITE_API_BASE?: string;
		readonly VITE_POSTHOG_KEY?: string;
		readonly VITE_POSTHOG_HOST?: string;
	}
}

export {};
