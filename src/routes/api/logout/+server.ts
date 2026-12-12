import { SESSION_COOKIE, isHttps } from '$lib/server/core/auth';
import { route } from '$lib/server/core/http';

export const POST = route(({ cookies, request }) => {
	cookies.delete(SESSION_COOKIE, { path: '/', secure: isHttps(request) });
	return { ok: true };
});
