import {
	SESSION_COOKIE,
	checkCredentials,
	createSession,
	isHttps,
	loginAllowed,
	recordLoginFailure,
	recordLoginSuccess
} from '$lib/server/core/auth';
import { HttpError, route, sleep } from '$lib/server/core/http';

export const POST = route(async ({ request, cookies, getClientAddress }) => {
	const ip = getClientAddress();
	const allowed = loginAllowed(ip);
	if (!allowed.ok) {
		throw new HttpError(`Too many failed attempts. Try again in ${Math.ceil(allowed.retryAfterMs / 60_000)} min.`, 429);
	}
	const body = await request.json().catch(() => ({}));
	const username = String(body?.username ?? '');
	const password = String(body?.password ?? '');
	if (!checkCredentials(username, password)) {
		recordLoginFailure(ip);
		await sleep(500);
		throw new HttpError('Invalid username or password', 401);
	}
	recordLoginSuccess(ip);
	const { token, maxAge } = createSession(username);
	cookies.set(SESSION_COOKIE, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		// Plain-HTTP LAN access must still work; behind HTTPS the cookie is marked secure.
		secure: isHttps(request),
		maxAge
	});
	return { ok: true };
});
