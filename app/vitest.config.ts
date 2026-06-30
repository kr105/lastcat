import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Pure-helper unit tests only (no SvelteKit plugin). The $lib alias mirrors
// the app so test files can import the same way the source does.
export default defineConfig({
	resolve: {
		alias: {
			$lib: fileURLToPath(new URL('./src/lib', import.meta.url))
		}
	},
	test: {
		include: ['src/**/*.test.ts'],
		environment: 'node'
	}
});
