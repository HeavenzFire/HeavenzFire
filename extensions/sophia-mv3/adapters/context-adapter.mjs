const DEFAULT_MAX_BYTES = 64 * 1024;
const TEXT_MIME = new Set(['text/plain', 'text/markdown', 'text/csv', 'application/json']);

export async function normalizeContextFile(file, { maxBytes = DEFAULT_MAX_BYTES, cryptoImpl = crypto } = {}) {
  if (!file || typeof file.arrayBuffer !== 'function') throw new TypeError('INVALID_FILE');
  if (file.size > maxBytes) throw new RangeError('CONTEXT_FILE_TOO_LARGE');
  const mime = String(file.type || 'application/octet-stream').toLowerCase();
  if (!TEXT_MIME.has(mime)) throw new TypeError('UNSUPPORTED_CONTEXT_MIME');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const digest = await cryptoImpl.subtle.digest('SHA-256', bytes);
  const contentHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  return {
    name: String(file.name || 'unnamed').slice(0, 255),
    mime,
    bytes: bytes.byteLength,
    contentHash,
    text
  };
}

export function normalizePageExcerpt({ text, origin, title = '', maxChars = 12000 }) {
  if (typeof text !== 'string' || typeof origin !== 'string') throw new TypeError('INVALID_PAGE_CONTEXT');
  const url = new URL(origin);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new TypeError('INVALID_CONTEXT_ORIGIN');
  }
  return {
    source: 'user-captured-page',
    origin: url.origin,
    title: String(title).slice(0, 300),
    text: text.slice(0, maxChars),
    truncated: text.length > maxChars
  };
}
