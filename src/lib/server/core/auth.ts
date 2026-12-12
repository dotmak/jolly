import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cfg } from '$lib/server/core/config';
import { kvGet, kvSet } from '$lib/server/core/db';

export const SESSION_COOKIE = 'md_session';

let key: Buffer | null = null;

/** HMAC key = secret + password, so changing APP_PASSWORD invalidates existing sessions. */
function signingKey(): Buffer {
	if (key) return key;
	const a = cfg().auth;
	let secret = a.sessionSecret || kvGet<string>('auth:secret');
	if (!secret) {
		secret = randomBytes(32).toString('hex');
		kvSet('auth:secret', secret);
	}
	key = createHash('sha256').update(`${secret}\0${a.username}\0${a.password}`).digest();
	return key;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const sign = (payload: string) => createHmac('sha256', signingKey()).update(payload).digest('base64url');

export function createSession(user: string): { token: string; maxAge: number } {
	const maxAge = cfg().auth.sessionDays * 86400;
	const payload = b64url(JSON.stringify({ u: user, exp: Date.now() + maxAge * 1000 }));
	return { token: `${payload}.${sign(payload)}`, maxAge };
}

export function verifySession(token: string | undefined): string | null {
	if (!token) return null;
	const [payload, sig] = token.split('.');
	if (!payload || !sig) return null;
	const expected = Buffer.from(sign(payload));
	const given = Buffer.from(sig);
	if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
	try {
		const { u, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
		return typeof u === 'string' && typeof exp === 'number' && exp > Date.now() ? u : null;
	} catch {
		return null;
	}
}

/**
 * Whether the browser is talking to us over HTTPS. adapter-node assumes https when ORIGIN is
 * unset, so `url.protocol` can't be trusted for plain-HTTP LAN access.
 */
export function isHttps(request: Request): boolean {
	const a = cfg().auth;
	if (a.cookieSecure === 'true') return true;
	if (a.cookieSecure === 'false') return false;
	const forwarded = request.headers.get('x-forwarded-proto')?.split(',')[0].trim();
	if (forwarded) return forwarded === 'https';
	return a.origin.startsWith('https://');
}

const digest = (s: string) => createHash('sha256').update(s).digest();

export function checkCredentials(username: string, password: string): boolean {
	const a = cfg().auth;
	const userOk = timingSafeEqual(digest(username), digest(a.username));
	const passOk = timingSafeEqual(digest(password), digest(a.password));
	return userOk && passOk && a.password.length > 0;
}

// --- simple brute-force protection -------------------------------------------------

const attempts = new Map<string, { count: number; first: number; lockedUntil: number }>();
const WINDOW = 15 * 60_000;
const MAX_FAILURES = 5;

export function loginAllowed(ip: string): { ok: boolean; retryAfterMs: number } {
	const a = attempts.get(ip);
	if (a && a.lockedUntil > Date.now()) return { ok: false, retryAfterMs: a.lockedUntil - Date.now() };
	return { ok: true, retryAfterMs: 0 };
}

export function recordLoginFailure(ip: string): void {
	const now = Date.now();
	let a = attempts.get(ip);
	if (!a || now - a.first > WINDOW) a = { count: 0, first: now, lockedUntil: 0 };
	a.count++;
	if (a.count >= MAX_FAILURES) a.lockedUntil = now + WINDOW;
	attempts.set(ip, a);
}

export function recordLoginSuccess(ip: string): void {
	attempts.delete(ip);
}
