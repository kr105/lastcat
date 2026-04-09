import { writable } from 'svelte/store';

export interface ToastMessage {
	id: string;
	text: string;
	type: 'success' | 'error' | 'info' | 'warning';
	action?: { label: string; callback: () => void };
	duration?: number;
}

function createToastStore() {
	const { subscribe, update } = writable<ToastMessage[]>([]);
	const timers = new Map<string, ReturnType<typeof setTimeout>>();

	function clearTimer(id: string) {
		const t = timers.get(id);
		if (t !== undefined) {
			clearTimeout(t);
			timers.delete(id);
		}
	}

	function dismiss(id: string) {
		clearTimer(id);
		update((toasts) => toasts.filter((t) => t.id !== id));
	}

	return {
		subscribe,

		show: (toast: Omit<ToastMessage, 'id'>) => {
			const id = Math.random().toString(36).slice(2);
			const duration = toast.duration ?? 4000;
			update((toasts) => [...toasts, { ...toast, id }]);
			if (duration > 0) {
				timers.set(id, setTimeout(() => dismiss(id), duration));
			}
			return id;
		},

		dismiss,

		clear: () => {
			for (const t of timers.values()) clearTimeout(t);
			timers.clear();
			update(() => []);
		},
	};
}

export const toastStore = createToastStore();
