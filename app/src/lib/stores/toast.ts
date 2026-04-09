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

	function dismiss(id: string) {
		update((toasts) => toasts.filter((t) => t.id !== id));
	}

	return {
		subscribe,

		show: (toast: Omit<ToastMessage, 'id'>) => {
			const id = Math.random().toString(36).slice(2);
			const duration = toast.duration ?? 4000;
			update((toasts) => [...toasts, { ...toast, id }]);
			if (duration > 0) {
				setTimeout(() => dismiss(id), duration);
			}
			return id;
		},

		dismiss,

		clear: () => update(() => []),
	};
}

export const toastStore = createToastStore();
