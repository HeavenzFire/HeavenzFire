'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createEgressGateway } = require('./egress-gateway.cjs');
function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}
function fixture({ allowlist = ['api.example.org'], resolver, transport, maxRedirects = 3 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-egress-'));
  const gateway = createEgressGateway({ allowlist, auditLogPath: path.join(dir, 'audit.jsonl'),
    resolver: resolver || (async () => [{ address: '93.184.216.34', family: 4 }]),
    transport: transport || (async () => ({ status: 200, headers: {}, body: 'ok' })), maxRedirects });
  return { dir, gateway, log: () => fs.readFileSync(path.join(dir, 'audit.jsonl'), 'utf8'),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
test('unknown destinations fail closed before transport', async () => {
  let calls = 0; const f = fixture({ transport: async () => { calls++; return { status: 200, headers: {} }; } });
  try {
    assert.equal((await f.gateway.request('https://unknown.example.org/data')).reason, 'destination_not_allowlisted');
    assert.equal(calls, 0); assert.deepEqual(f.gateway.snapshot(), { attempted: 1, blocked: 1, allowed: 0 });
  } finally { f.cleanup(); }
});
test('private, loopback, link-local, IPv6 and mixed DNS answers fail closed', async () => {
  for (const records of [[{ address: '127.0.0.1' }], [{ address: '10.1.2.3' }],
    [{ address: '169.254.1.2' }], [{ address: '192.168.1.2' }], [{ address: '::1' }],
    [{ address: '93.184.216.34' }, { address: '10.0.0.1' }]]) {
    let calls = 0; const f = fixture({ resolver: async () => records,
      transport: async () => { calls++; return { status: 200, headers: {} }; } });
    try {
      assert.equal((await f.gateway.request('https://api.example.org/')).reason, 'dns_resolution_or_address_denied');
      assert.equal(calls, 0);
    } finally { f.cleanup(); }
  }
});
test('only safe headers egress; cookies and response Set-Cookie are removed; bodies denied', async () => {
  let captured; const f = fixture({ transport: async req => { captured = req;
    return { status: 200, headers: { 'set-cookie': 'sid=secret', 'content-type': 'text/plain' }, body: 'ok' }; } });
  try {
    const ok = await f.gateway.request('https://api.example.org/data', { headers: {
      Cookie: 'sid=secret', Authorization: 'Bearer secret', Referer: 'https://private/',
      'User-Agent': 'tracker', Accept: 'application/json' } });
    assert.equal(ok.ok, true); assert.deepEqual(captured.headers, { accept: 'application/json' });
    assert.equal('set-cookie' in ok.headers, false);
    assert.equal((await f.gateway.request('https://api.example.org/upload', { method: 'POST', body: 'private-data' })).reason, 'request_body_denied');
    assert.deepEqual(f.gateway.snapshot(), { attempted: 2, blocked: 1, allowed: 1 });
  } finally { f.cleanup(); }
});
test('redirect destinations are re-authorized and unknown tracking hosts blocked', async () => {
  let calls = 0; const f = fixture({ transport: async () => { calls++;
    return { status: 302, headers: { location: 'https://tracker.example.net/pixel' } }; } });
  try {
    assert.equal((await f.gateway.request('https://api.example.org/start')).reason, 'tracking_destination_denied');
    assert.equal(calls, 1); assert.deepEqual(f.gateway.snapshot(), { attempted: 1, blocked: 1, allowed: 1 });
  } finally { f.cleanup(); }
});
test('DNS is resolved again on redirect and a rebinding answer is denied', async () => {
  let lookups = 0, calls = 0;
  const f = fixture({
    resolver: async () => {
      lookups++;
      return [{ address: lookups === 1 ? '93.184.216.34' : '127.0.0.1', family: 4 }];
    },
    transport: async () => { calls++; return { status: 302, headers: { location: '/next' } }; }
  });
  try {
    assert.equal((await f.gateway.request('https://api.example.org/start')).reason, 'dns_resolution_or_address_denied');
    assert.equal(lookups, 2);
    assert.equal(calls, 1);
    assert.deepEqual(f.gateway.snapshot(), { attempted: 1, blocked: 1, allowed: 1 });
  } finally { f.cleanup(); }
});
test('redirect loops, excess hops, insecure redirects and missing locations fail closed', async () => {
  const cases = [
    { maxRedirects: 2, location: 'https://api.example.org/next', calls: 2, reason: 'redirect_loop' },
    { maxRedirects: 3, location: 'http://api.example.org/next', calls: 1, reason: 'redirect_url_policy_denied' },
    { maxRedirects: 3, location: null, calls: 1, reason: 'redirect_denied' }
  ];
  for (const item of cases) {
    let calls = 0; const f = fixture({ maxRedirects: item.maxRedirects, transport: async () => {
      calls++; return { status: 302, headers: item.location ? { location: item.location } : {} }; } });
    try { assert.equal((await f.gateway.request('https://api.example.org/start')).reason, item.reason); assert.equal(calls, item.calls); }
    finally { f.cleanup(); }
  }
  let calls = 0; const f = fixture({ transport: async () => { calls++; return { status: 302, headers: { location: '/start' } }; } });
  try { assert.equal((await f.gateway.request('https://api.example.org/start')).reason, 'redirect_loop'); assert.equal(calls, 1); }
  finally { f.cleanup(); }
});
test('distinct redirect hops stop at the configured maximum', async () => {
  let calls = 0;
  const f = fixture({ maxRedirects: 2, transport: async () => {
    calls++;
    return { status: 302, headers: { location: 'https://api.example.org/hop-' + calls } };
  } });
  try {
    assert.equal((await f.gateway.request('https://api.example.org/start')).reason, 'redirect_denied');
    assert.equal(calls, 3);
  } finally { f.cleanup(); }
});
test('HTTP, credentials, IP literals, custom ports and unsafe methods are denied', async () => {
  const f = fixture();
  try {
    for (const url of ['http://api.example.org/', 'https://u:p@api.example.org/', 'https://127.0.0.1/', 'https://api.example.org:8443/'])
      assert.equal((await f.gateway.request(url)).ok, false);
    assert.equal((await f.gateway.request('https://api.example.org/', { method: 'PUT' })).reason, 'method_denied');
    assert.equal(f.gateway.snapshot().allowed, 0);
  } finally { f.cleanup(); }
});
test('DNS errors, empty answers, transport errors and malformed safe headers fail closed', async () => {
  const cases = [
    fixture({ resolver: async () => { throw new Error('offline'); } }),
    fixture({ resolver: async () => [] }),
    fixture({ transport: async () => { throw new Error('offline'); } })
  ];
  try { for (const f of cases) assert.equal((await f.gateway.request('https://api.example.org/')).ok, false); }
  finally { cases.forEach(f => f.cleanup()); }
  const f = fixture();
  try { assert.equal((await f.gateway.request('https://api.example.org/', { headers: { Accept: 'bad\r\nInjected: yes' } })).reason, 'request_header_invalid'); }
  finally { f.cleanup(); }
});
test('audit records exclude destinations and payload data and form a verifiable hash chain', async () => {
  const f = fixture();
  try {
    await f.gateway.request('https://api.example.org/private', { headers: { Accept: 'application/json' } });
    await f.gateway.request('https://not-allowed.example.net/pixel');
    const raw = f.log();
    for (const secret of ['person@example.org', 'private', 'application/json', 'not-allowed.example.net']) assert.equal(raw.includes(secret), false);
    const events = raw.trim().split('\n').map(line => JSON.parse(line)); let previous = '0'.repeat(64);
    for (let i = 0; i < events.length; i++) {
      const event = events[i]; assert.equal(event.seq, i + 1); assert.equal(event.previousHash, previous);
      const unsigned = { ...event }; delete unsigned.hash;
      assert.equal(crypto.createHash('sha256').update(canonical(unsigned)).digest('hex'), event.hash);
      previous = event.hash;
    }
    assert.deepEqual(f.gateway.snapshot(), { attempted: 2, blocked: 1, allowed: 1 });
  } finally { f.cleanup(); }
});

test('validated DNS addresses are passed to the pinned transport with redirects disabled', async () => {
  let captured;
  const f = fixture({ transport: async options => { captured = options; return { status: 200, headers: {}, body: 'ok' }; } });
  try {
    await f.gateway.request('https://api.example.org/health');
    assert.deepEqual(captured.pinnedAddresses, ['93.184.216.34']);
    assert.equal(captured.servername, 'api.example.org');
    assert.equal(captured.automaticRedirects, false);
    assert.equal(captured.maxResponseBytes, 1048576);
  } finally { f.cleanup(); }
});

test('query strings are denied before egress to prevent URL-based data exfiltration', async () => {
  let calls = 0;
  const f = fixture({ transport: async () => { calls++; return { status: 200, headers: {} }; } });
  try {
    assert.equal((await f.gateway.request('https://api.example.org/status?email=person@example.org')).reason, 'query_string_denied');
    assert.equal(calls, 0);
    assert.deepEqual(f.gateway.snapshot(), { attempted: 1, blocked: 1, allowed: 0 });
    assert.equal(f.log().includes('person@example.org'), false);
  } finally { f.cleanup(); }
});
test('known analytics and beacon hosts and paths are blocked even if allowlisted', async () => {
  let calls = 0;
  const f = fixture({ allowlist: ['api.example.org', 'analytics.example.org'],
    transport: async () => { calls++; return { status: 200, headers: {} }; } });
  try {
    assert.equal((await f.gateway.request('https://analytics.example.org/collect')).reason, 'tracking_destination_denied');
    assert.equal((await f.gateway.request('https://api.example.org/pixel.gif')).reason, 'tracking_destination_denied');
    assert.equal(calls, 0);
    assert.deepEqual(f.gateway.snapshot(), { attempted: 2, blocked: 2, allowed: 0 });
  } finally { f.cleanup(); }
});


test('strict local-only mode denies every remote egress adapter request', async () => {
  const previous = process.env.HF_EGRESS_STRICT_LOCAL_ONLY;
  process.env.HF_EGRESS_STRICT_LOCAL_ONLY = 'true';
  const auditDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-egress-strict-'));
  try {
    const gateway = createEgressGateway({
      auditLogPath: path.join(auditDir, 'audit.jsonl'),
      allowlist: ['example.com'],
      resolver: async () => [{ address: '93.184.216.34' }],
      transport: async () => ({ status: 200, headers: {}, body: Buffer.from('should not run') })
    });
    const result = await gateway.request('https://example.com/resource');
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'strict_local_only_remote_egress_denied');
    assert.equal(gateway.snapshot().allowed, 0);
  } finally {
    fs.rmSync(auditDir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.HF_EGRESS_STRICT_LOCAL_ONLY;
    else process.env.HF_EGRESS_STRICT_LOCAL_ONLY = previous;
  }
});
