import { createHash } from 'node:crypto';

/**
 * Minimal bencode walker: computes the v1 info-hash (SHA-1 of the raw `info` dictionary)
 * so we can match torrents we add with what qBittorrent reports.
 */
export function infoHash(buf: Uint8Array): string | null {
	try {
		if (buf[0] !== 0x64 /* d */) return null;
		let i = 1;
		while (buf[i] !== 0x65 /* e */) {
			const keyEnd = skip(buf, i);
			// raw key including its length prefix, e.g. "4:info"
			const key = Buffer.from(buf.subarray(i, keyEnd)).toString('latin1');
			const valueEnd = skip(buf, keyEnd);
			if (key === '4:info') {
				return createHash('sha1').update(buf.subarray(keyEnd, valueEnd)).digest('hex');
			}
			i = valueEnd;
		}
		return null;
	} catch {
		return null;
	}
}

/** Returns the index just past the bencoded value starting at `i`. */
function skip(buf: Uint8Array, i: number, depth = 0): number {
	if (i >= buf.length || depth > 64) throw new Error('bencode: out of bounds');
	const c = buf[i];
	if (c === 0x69 /* i */) {
		let j = i + 1;
		while (buf[j] !== 0x65) if (++j >= buf.length) throw new Error('bencode: bad int');
		return j + 1;
	}
	if (c === 0x6c /* l */ || c === 0x64 /* d */) {
		let j = i + 1;
		while (buf[j] !== 0x65) {
			j = skip(buf, j, depth + 1);
			if (j >= buf.length) throw new Error('bencode: unterminated');
		}
		return j + 1;
	}
	if (c >= 0x30 && c <= 0x39) {
		let colon = i;
		while (buf[colon] !== 0x3a /* : */) if (++colon >= buf.length) throw new Error('bencode: bad str');
		const len = Number(Buffer.from(buf.subarray(i, colon)).toString('ascii'));
		const end = colon + 1 + len;
		if (!Number.isFinite(len) || end > buf.length) throw new Error('bencode: bad length');
		return end;
	}
	throw new Error('bencode: unexpected byte');
}
