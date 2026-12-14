'use strict';
function normalizeDomain(input) {
  if (typeof input !== 'string') throw new TypeError('domain must be a string');
  const value = input.trim().toLowerCase().replace(/\.$/, '');
  if (!value || value.length > 253 || value.includes('..')) throw new Error('invalid domain');
  if (value.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) throw new Error('invalid domain');
  return value;
}
function parseHostsBlocklist(text) {
  if (typeof text !== 'string') throw new TypeError('blocklist must be text');
  const domains = new Set();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const fields = line.split(/\s+/);
    const candidate = fields.length > 1 && /^(0\.0\.0\.0|127\.0\.0\.1|::1)$/.test(fields[0]) ? fields[1] : fields[0];
    try { domains.add(normalizeDomain(candidate)); } catch { /* ignore malformed entries */ }
  }
  return domains;
}
function createDnsPolicy({ blockedDomains = [], allowedDomains = [] } = {}) {
  const blocked = new Set([...blockedDomains].map(normalizeDomain));
  const allowed = new Set([...allowedDomains].map(normalizeDomain));
  const matches = (set, domain) => [...set].some(root => domain === root || domain.endsWith('.' + root));
  return Object.freeze({
    decide(input) {
      const domain = normalizeDomain(input);
      if (matches(allowed, domain)) return Object.freeze({ domain, decision: 'allowed', reason: 'explicit-allowlist' });
      if (matches(blocked, domain)) return Object.freeze({ domain, decision: 'blocked', reason: 'local-blocklist' });
      return Object.freeze({ domain, decision: 'allowed', reason: 'no-match' });
    },
    blockedCount: blocked.size, allowedCount: allowed.size
  });
}
module.exports = { normalizeDomain, parseHostsBlocklist, createDnsPolicy };
