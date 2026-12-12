export class ApiError extends Error {
	constructor(
		message: string,
		public status: number
	) {
		super(message);
	}
}

type Options = RequestInit & { json?: unknown };

export async function api<T>(path: string, opts: Options = {}): Promise<T> {
	const { json, ...init } = opts;
	const headers = new Headers(init.headers);
	headers.set('Accept', 'application/json');
	if (json !== undefined) {
		headers.set('Content-Type', 'application/json');
		init.body = JSON.stringify(json);
		init.method ??= 'POST';
	}
	const res = await fetch(path, { ...init, headers });
	let data: unknown = null;
	try {
		data = await res.json();
	} catch {
		/* empty body */
	}
	if (res.status === 401 && !path.startsWith('/api/login')) {
		location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
	}
	if (!res.ok) {
		const msg = (data as { error?: string; message?: string } | null)?.error ??
			(data as { message?: string } | null)?.message ??
			`Request failed (${res.status})`;
		throw new ApiError(msg, res.status);
	}
	return data as T;
}

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';
