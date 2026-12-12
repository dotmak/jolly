import { SESSION_COOKIE, isHttps } from '$lib/server/auth';
import { route } from '$lib/server/http';

export const POST = route(({ cookies, request }) => {
	cookies.delete(SESSION_COOKIE, { path: '/', secure: isHttps(request) });
	return { ok: true };
});
