import { json, type Handle, type ServerInit } from '@sveltejs/kit';
import { SESSION_COOKIE, verifySession } from '$lib/server/auth';
import { cfg } from '$lib/server/config';
import { startJobs } from '$lib/server/jobs';

const PUBLIC = new Set(['/login', '/api/login', '/api/health']);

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
			'Media Discovery: set APP_PASSWORD in your environment (or AUTH_DISABLED=true if you really want no login).',
			{ status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } }
		);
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
