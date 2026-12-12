export interface Toast {
	id: number;
	kind: 'info' | 'success' | 'error';
	text: string;
}

export const toasts = $state<Toast[]>([]);
let seq = 0;

export function toast(text: string, kind: Toast['kind'] = 'info', ms = 5000) {
	const id = ++seq;
	toasts.push({ id, kind, text });
	setTimeout(() => dismiss(id), ms);
}

export function dismiss(id: number) {
	const i = toasts.findIndex((t) => t.id === id);
	if (i >= 0) toasts.splice(i, 1);
}
