const SECRET_KEY = /(?:authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|secret)/i;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi;
const QUERY_SECRET = /((?:^|[?&])(?:key|token|secret|api[_-]?key|access[_-]?token)=)[^&#\s]*/gi;
const COMMON_KEYS = /\b(sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,})\b/g;

export function redactText(input, extraSecrets = []) {
  let text = String(input ?? '');
  text = text.replace(BEARER, 'Bearer [REDACTED]');
  text = text.replace(QUERY_SECRET, '$1[REDACTED]');
  text = text.replace(COMMON_KEYS, '[REDACTED]');
  for (const secret of extraSecrets) {
    if (typeof secret === 'string' && secret.length >= 4) {
      text = text.split(secret).join('[REDACTED]');
    }
  }
  return text;
}

export function redactObject(value, extraSecrets = [], key = '') {
  if (SECRET_KEY.test(key)) return '[REDACTED]';
  if (typeof value === 'string') return redactText(value, extraSecrets);
  if (Array.isArray(value)) return value.map(item => redactObject(item, extraSecrets));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [
      k, redactObject(v, extraSecrets, k)
    ]));
  }
  return value;
}

export function assertSafeEndpoint(input) {
  const url = new URL(input);
  if (url.username || url.password || url.hash) throw new TypeError('ENDPOINT_CREDENTIALS_OR_FRAGMENT_FORBIDDEN');
  if ([...url.searchParams.keys()].some(k => SECRET_KEY.test(k))) {
    throw new TypeError('ENDPOINT_SECRET_QUERY_FORBIDDEN');
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (!loopback && url.protocol !== 'https:') throw new TypeError('REMOTE_ENDPOINT_REQUIRES_HTTPS');
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new TypeError('UNSUPPORTED_ENDPOINT_SCHEME');
  return url.origin + url.pathname.replace(/\/$/, '');
}
