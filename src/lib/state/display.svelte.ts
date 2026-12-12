import { browser } from '$app/environment';

/**
 * Per-device UI scale, applied as CSS `zoom` on <html>. TV browsers report a small
 * viewport (~960px) so the UI renders huge; zooming out fits more on screen.
 * Stored separately from prefs so each device keeps its own size.
 * The same logic runs inline in app.html before first paint — keep the two in sync.
 */
export const SCALE_KEY = 'media-discovery:scale';
export const SCALES = [1, 0.9, 0.8, 0.7, 0.6, 0.5] as const;
export const TV_SCALE = 0.6;

export type ScaleSetting = 'auto' | number;

export function looksLikeTv(): boolean {
	if (!browser) return false;
	const ua = navigator.userAgent;
	return (
		/\b(Android TV|GoogleTV|Google TV|SmartTV|SMART-TV|BRAVIA|AFT\w+|Tizen|Web0S|WebOS|HbbTV|CrKey|TV Bro)\b/i.test(ua) ||
		matchMedia('(any-pointer: none)').matches
	);
}

function load(): ScaleSetting {
	try {
		const v = localStorage.getItem(SCALE_KEY);
		const n = Number(v);
		return v && n > 0 && n <= 2 ? n : 'auto';
	} catch {
		return 'auto';
	}
}

export const display = $state<{ setting: ScaleSetting }>({ setting: browser ? load() : 'auto' });

export function effectiveScale(s: ScaleSetting = display.setting): number {
	return s === 'auto' ? (looksLikeTv() ? TV_SCALE : 1) : s;
}

if (browser) {
	$effect.root(() => {
		$effect(() => {
			const s = display.setting;
			const z = effectiveScale(s);
			const root = document.documentElement;
			root.style.zoom = z === 1 ? '' : String(z);
			root.style.setProperty('--zoom', String(z));
			try {
				if (s === 'auto') localStorage.removeItem(SCALE_KEY);
				else localStorage.setItem(SCALE_KEY, String(s));
			} catch {
				/* storage unavailable */
			}
		});
	});
}
