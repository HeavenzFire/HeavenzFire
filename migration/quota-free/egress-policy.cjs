const DEFAULT_PORTS = new Set([8765, 18797, 18990, 11434]);

function normalizeOrigins(origins) {
  if (!Array.isArray(origins)) throw new TypeError('allowedHttpsOrigins must be an array');
  return new Set(origins.map((value) => {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new TypeError('HTTPS allowlist entries must be bare origins without credentials, paths, query, or fragment');
    }
    return url.origin;
  }));
}

function isAllowedUrl(value, options = {}) {
  const url = new URL(value);
  if (url.username || url.password) return false;
  const ports = options.loopbackPorts || DEFAULT_PORTS;
  const loopback = ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(url.hostname);
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  if (loopback && url.protocol === 'http:' && ports.has(port)) return true;
  const allowed = normalizeOrigins(options.allowedHttpsOrigins || []);
  return url.protocol === 'https:' && allowed.has(url.origin);
}

module.exports = { DEFAULT_PORTS, isAllowedUrl, normalizeOrigins };
