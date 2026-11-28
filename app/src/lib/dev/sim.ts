import { dev } from '$app/environment';

/**
 * True when the dev simulator should drive the UI: a dev build opened
 * with `?sim=1`. Production builds always return false, so the
 * simulator cannot be reached from the deployed site.
 */
export function isSimMode(url: URL): boolean {
	return dev && url.searchParams.get('sim') === '1';
}
