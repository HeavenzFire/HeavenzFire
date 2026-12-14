'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { strictLocalOnly } = require('./strict-local-policy.cjs');
const dns = require('node:dns').promises;
const net = require('node:net');
const https = require('node:https');
const ZERO_HASH = '0'.repeat(64);
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const SAFE_METHODS = new Set(['GET', 'HEAD']);
const SAFE_HEADERS = new Set(['accept']);
const TRACKING_HOST_LABEL = /^(analytics?|telemetry|metrics?|tracking|track|beacon|pixel|collect|segment|amplitude|mixpanel|matomo|plausible|posthog|datadog|sentry)$/i;
const TRACKING_PATH = /(?:^|\/)(?:analytics?|telemetry|metrics?|tracking|track|beacon|pixel|collect)(?:\.[a-z0-9]{1,8})?(?:\/|$)/i;
function sha256(v) { return crypto.createHash('sha256').update(v).digest('hex'); }
function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}
function isPublicIPv4(address) {
  if (net.isIP(address) !== 4) return false;
  const [a, b] = address.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && (b === 0 || b === 168)) return false;
  if (a === 198 && (b === 18 || b === 19 || b === 51)) return false;
  if (a === 203 && b === 0) return false;
  return true;
}
function isTrackingDestination(url) {
  const labels = url.hostname.split('.');
  return labels.some(label => TRACKING_HOST_LABEL.test(label)) || TRACKING_PATH.test(url.pathname);
}
function safeHost(v) {
  return typeof v === 'string' && v.length <= 253 && v === v.toLowerCase() &&
    /^[a-z0-9.-]+$/.test(v) && !v.startsWith('.') && !v.endsWith('.') && !v.includes('..');
}
function normalizeHeaders(input = {}) {
  const out = {};
  for (const [raw, value] of Object.entries(input)) {
    const name = raw.toLowerCase();
    if (!SAFE_HEADERS.has(name)) continue;
    if (typeof value !== 'string' || value.length > 256 || /[\r\n]/.test(value)) throw new TypeError('request_header_invalid');
    out[name] = value;
  }
  return out;
}
function createPinnedHttpsTransport({ timeoutMs = 10000 } = {}) {
  return ({ url, method, headers, pinnedAddresses, servername, maxResponseBytes }) => new Promise((resolve, reject) => {
    if (!Array.isArray(pinnedAddresses) || !pinnedAddresses.length ||
        pinnedAddresses.some(address => !isPublicIPv4(address))) return reject(new Error('pinned_address_invalid'));
    const target = new URL(url);
    const request = https.request({
      protocol: 'https:', hostname: target.hostname, port: 443,
      path: target.pathname + target.search, method, headers,
      servername, rejectUnauthorized: true, agent: false,
      lookup: (_hostname, _options, callback) => callback(null, pinnedAddresses[0], 4)
    }, response => {
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > maxResponseBytes) {
          request.destroy(new Error('response_too_large'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => resolve({
        status: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks)
      }));
    });
    request.setTimeout(timeoutMs, () => request.destroy(new Error('transport_timeout')));
    request.on('error', reject);
    request.end();
  });
}

function createEgressGateway({ allowlist = [], auditLogPath, resolver = host => dns.lookup(host, { all: true, verbatim: true }),
  transport, maxRedirects = 3, maxResponseBytes = 1048576 } = {}) {
  if (!Array.isArray(allowlist) || !allowlist.length) throw new TypeError('egress_allowlist_required');
  if (typeof auditLogPath !== 'string' || !auditLogPath) throw new TypeError('audit_log_path_required');
  if (typeof resolver !== 'function') throw new TypeError('resolver_invalid');
  if (transport === undefined) transport = createPinnedHttpsTransport();
  if (typeof transport !== 'function') throw new TypeError('transport_invalid');
  if (!Number.isSafeInteger(maxRedirects) || maxRedirects < 0 || maxRedirects > 10) throw new RangeError('max_redirects_out_of_range');
  if (!Number.isSafeInteger(maxResponseBytes) || maxResponseBytes < 1 || maxResponseBytes > 10485760) throw new RangeError('max_response_bytes_out_of_range');
  const hosts = new Set(allowlist.map(host => {
    if (!safeHost(host)) throw new TypeError('allowlist_host_invalid');
    return host;
  }));
  const logPath = path.resolve(auditLogPath);
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  if (!fs.existsSync(logPath)) fs.writeFileSync(logPath, '', { mode: 0o600, flag: 'wx' });
  try { fs.chmodSync(logPath, 0o600); } catch { throw new Error('audit_log_permissions_failed'); }
  const counts = { attempted: 0, blocked: 0, allowed: 0 };
  function audit(outcome, reason) {
    let previousHash = ZERO_HASH, seq = 1;
    const raw = fs.readFileSync(logPath, 'utf8');
    const lines = raw.split('\n').filter(Boolean);
    if (lines.length) {
      let prior = ZERO_HASH;
      for (let i = 0; i < lines.length; i++) {
        const event = JSON.parse(lines[i]);
        const unsignedPrior = { ...event }; delete unsignedPrior.hash;
        if (event.seq !== i + 1 || event.previousHash !== prior || sha256(canonical(unsignedPrior)) !== event.hash) {
          throw new Error('audit_chain_invalid');
        }
        prior = event.hash;
      }
      previousHash = prior;
      seq = lines.length + 1;
    }
    const unsigned = { schema: 'hf.egress-audit.v1', seq, outcome, reason, previousHash };
    const event = { ...unsigned, hash: sha256(canonical(unsigned)) };
    fs.appendFileSync(logPath, JSON.stringify(event) + '\n', { mode: 0o600 });
  }
  function deny(reason) { counts.blocked++; audit('blocked', reason); return { ok: false, blocked: true, reason }; }
  async function resolvePublic(host) {
    if (!safeHost(host) || !hosts.has(host)) throw new Error('destination_not_allowlisted');
    const records = await resolver(host);
    if (!Array.isArray(records) || !records.length) throw new Error('dns_no_records');
    const addresses = [...new Set(records.map(r => r && r.address))];
    if (addresses.length !== records.length || addresses.some(a => !isPublicIPv4(a))) throw new Error('dns_address_not_public_ipv4');
    return addresses;
  }
  async function request(input, options = {}) {
    counts.attempted++;
    if (strictLocalOnly()) return deny('strict_local_only_remote_egress_denied');
    let current;
    try {
      current = new URL(input);
      if (current.protocol !== 'https:' || current.username || current.password || (current.port && current.port !== '443') || current.hash) return deny('url_policy_denied');
      if (current.search) return deny('query_string_denied');
      if (isTrackingDestination(current)) return deny('tracking_destination_denied');
      if (options.body !== undefined && options.body !== null && options.body !== '') return deny('request_body_denied');
      const method = String(options.method || 'GET').toUpperCase();
      if (!SAFE_METHODS.has(method)) return deny('method_denied');
      const headers = normalizeHeaders(options.headers);
      const visited = new Set();
      for (let hop = 0; hop <= maxRedirects; hop++) {
        if (visited.has(current.href)) return deny('redirect_loop');
        visited.add(current.href);
        let addresses;
        try { addresses = await resolvePublic(current.hostname); }
        catch (e) {
          const reason = e && e.message === 'destination_not_allowlisted' ? 'destination_not_allowlisted' :
            e && e.message === 'dns_no_records' ? 'dns_no_records' : 'dns_resolution_or_address_denied';
          return deny(reason);
        }
        let response;
        try {
          response = await transport({ url: current.href, method, headers: { ...headers },
            pinnedAddresses: [...addresses], servername: current.hostname, automaticRedirects: false, maxResponseBytes });
        } catch { return deny('transport_failed'); }
        if (!response || !Number.isInteger(response.status)) return deny('invalid_transport_response');
        counts.allowed++;
        audit('allowed', 'request_hop');
        if (REDIRECTS.has(response.status)) {
          const location = response.headers && (response.headers.location || response.headers.Location);
          if (typeof location !== 'string' || !location || hop === maxRedirects) return deny('redirect_denied');
          try {
            const next = new URL(location, current);
            if (next.protocol !== 'https:' || next.username || next.password || (next.port && next.port !== '443') || next.hash) return deny('redirect_url_policy_denied');
            if (next.search) return deny('query_string_denied');
            if (isTrackingDestination(next)) return deny('tracking_destination_denied');
            current = next;
          } catch { return deny('redirect_url_invalid'); }
          continue;
        }
        const clean = {};
        for (const [name, value] of Object.entries(response.headers || {})) if (name.toLowerCase() !== 'set-cookie') clean[name.toLowerCase()] = value;
        return { ok: true, status: response.status, headers: clean, body: response.body };
      }
      return deny('redirect_limit_exceeded');
    } catch (e) {
      return deny(e && e.message === 'request_header_invalid' ? 'request_header_invalid' : 'request_invalid');
    }
  }
  return Object.freeze({ request, snapshot: () => ({ ...counts }) });
}
module.exports = { createEgressGateway, createPinnedHttpsTransport, isPublicIPv4 };
