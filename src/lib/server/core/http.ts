import { json, type RequestEvent } from '@sveltejs/kit';

export class HttpError extends Error {
	constructor(
		message: string,
		public status = 500
	) {
		super(message);
	}
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Human readable message for fetch/network errors (Node puts the useful bit in `cause`). */
export function errMsg(e: unknown): string {
	if (e instanceof Error) {
		const cause = (e as Error & { cause?: { code?: string; message?: string } }).cause;
		if (e.name === 'TimeoutError') return 'request timed out';
		if (cause?.code) return cause.code;
		if (cause?.message) return cause.message;
		return e.message;
	}
	return String(e);
}

export function errorResponse(e: unknown): Response {
	if (e instanceof HttpError) {
		if (e.status >= 500) console.warn(`[api] ${e.status} ${e.message}`);
		return json({ error: e.message }, { status: e.status });
	}
	if (e instanceof Error && e.name === 'TimeoutError') {
		return json({ error: 'Upstream service timed out' }, { status: 504 });
	}
	if (e instanceof SyntaxError) {
		return json({ error: 'Invalid request body' }, { status: 400 });
	}
	console.error('[api] unexpected error', e);
	return json({ error: e instanceof Error ? e.message : 'Internal error' }, { status: 500 });
}

/** Wrap an endpoint: plain return values become JSON, errors become `{ error }` JSON. */
export function route<E extends RequestEvent>(fn: (event: E) => unknown | Promise<unknown>) {
	return async (event: E): Promise<Response> => {
		try {
			const out = await fn(event);
			return out instanceof Response ? out : json(out);
		} catch (e) {
			return errorResponse(e);
		}
	};
}

/** Run `fn` over `items` with at most `limit` concurrent calls. */
export async function mapLimit<T, R>(
	items: T[],
	limit: number,
	fn: (item: T) => Promise<R>
): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const i = next++;
			out[i] = await fn(items[i]);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return out;
}

export function normImdb(v: unknown): string | null {
	if (v === null || v === undefined) return null;
	const m = String(v).match(/(\d{5,10})/);
	return m ? `tt${m[1].padStart(7, '0')}` : null;
}

export function intParam(v: string | null): number | undefined {
	if (!v) return undefined;
	const n = Number.parseInt(v, 10);
	return Number.isInteger(n) && n > 0 ? n : undefined;
}
