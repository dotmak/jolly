import { json, type Handle, type ServerInit } from '@sveltejs/kit';
import { SESSION_COOKIE, verifySession } from '$lib/server/core/auth';
import { cfg } from '$lib/server/core/config';
import { startJobs } from '$lib/server/jobs';

const PUBLIC = new Set(['/login', '/api/login', '/api/health']);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Browsers send Origin (and Sec-Fetch-Site) on every non-GET fetch, so a request from another
 * site or port is recognisable. Requests without Origin (curl, scripts) aren't from a browser
 * page and can't carry a victim's cookie, so they're allowed.
 */
function sameOrigin(request: Request): boolean {
	const site = request.headers.get('sec-fetch-site');
	if (site && site !== 'same-origin' && site !== 'none') return false;
	const origin = request.headers.get('origin');
	if (!origin) return true;
	let host: string;
	try {
		host = new URL(origin).host.toLowerCase();
	} catch {
		return false;
	}
	const allowed = [
		request.headers.get('host'),
		request.headers.get('x-forwarded-host')?.split(',')[0].trim(),
		URL.canParse(cfg().auth.origin) ? new URL(cfg().auth.origin).host : null
	];
	return allowed.some((h) => !!h && h.toLowerCase() === host);
}

export const init: ServerInit = () => {
	const a = cfg().auth;
	if (!a.disabled && !a.password) {
		console.error('[auth] APP_PASSWORD is not set – every request will be refused until it is.');
	} else if (a.disabled) {
		console.warn('[auth] AUTH_DISABLED=true – anyone who can reach this app can use it.');
	}
	startJobs();
};

export const handle: Handle = async ({ event, resolve }) => {
	const { pathname, search } = event.url;
	const a = cfg().auth;

	// FileList requires auto-download tools to be password protected, so refuse to run open by accident.
	if (!a.disabled && !a.password) {
		return new Response(
			'Jolly: set APP_PASSWORD in your environment (or AUTH_DISABLED=true if you really want no login).',
			{ status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } }
		);
	}

	// Cross-site request protection for every state-changing API call (download, delete files,
	// follow, settings…). SvelteKit's own check only covers form content types; a request with no
	// or an unusual content type would slip past it – and the session cookie is still sent by
	// pages on the same host/IP on another port (e.g. qBittorrent's or Jellyfin's web UI).
	if (pathname.startsWith('/api/') && !SAFE_METHODS.has(event.request.method) && !sameOrigin(event.request)) {
		return json({ error: 'Cross-site request refused' }, { status: 403 });
	}

	event.locals.user = a.disabled ? 'local' : verifySession(event.cookies.get(SESSION_COOKIE));

	if (!event.locals.user && !PUBLIC.has(pathname)) {
		if (pathname.startsWith('/api/')) return json({ error: 'Not signed in' }, { status: 401 });
		const next = encodeURIComponent(pathname + search);
		return new Response(null, { status: 303, headers: { location: `/login?next=${next}` } });
	}

	const response = await resolve(event);
	try {
		response.headers.set('X-Content-Type-Options', 'nosniff');
		response.headers.set('X-Frame-Options', 'DENY');
		response.headers.set('Referrer-Policy', 'no-referrer');
	} catch {
		/* immutable headers */
	}
	return response;
};
