export function bytes(n: number): string {
	if (!n) return '0 B';
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
	const v = n / 1024 ** i;
	return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

export const speed = (n: number) => (n > 0 ? `${bytes(n)}/s` : '—');

export function ago(ts: number | null): string {
	if (!ts) return '—';
	const s = Math.max(0, (Date.now() - ts) / 1000);
	if (s < 60) return 'just now';
	if (s < 3600) return `${Math.floor(s / 60)}m ago`;
	if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
	if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
	if (s < 86400 * 365) return `${Math.floor(s / (86400 * 30))}mo ago`;
	return `${Math.floor(s / (86400 * 365))}y ago`;
}

export function eta(seconds: number): string {
	if (!seconds || seconds >= 8640000) return '∞';
	const h = Math.floor(seconds / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	if (h > 48) return `${Math.floor(h / 24)}d`;
	if (h) return `${h}h ${m}m`;
	if (m) return `${m}m`;
	return `${seconds}s`;
}

export const clock = (ts: number) =>
	new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export function date(d: string | null): string {
	if (!d) return '';
	return new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
