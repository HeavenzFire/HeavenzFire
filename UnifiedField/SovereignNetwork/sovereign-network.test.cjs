'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const dns = require('./dns-policy.cjs'), transport = require('./dns-transports.cjs'), wg = require('./wireguard-profile.cjs');
const key = Buffer.alloc(32, 7).toString('base64'), query = Buffer.alloc(12);

test('hosts parser accepts hosts-format and plain domains', () => assert.deepEqual([...dns.parseHostsBlocklist('# comment\n0.0.0.0 ads.example\n127.0.0.1 tracker.example\nmetrics.example')].sort(), ['ads.example','metrics.example','tracker.example']));
test('policy blocks exact and descendant domains without suffix lookalikes', () => {
  const p = dns.createDnsPolicy({ blockedDomains: ['ads.example'] });
  assert.equal(p.decide('ads.example').decision, 'blocked'); assert.equal(p.decide('img.ads.example').decision, 'blocked'); assert.equal(p.decide('notads.example').decision, 'allowed');
});
test('explicit allowlist overrides blocklist for its subtree', () => {
  const p = dns.createDnsPolicy({ blockedDomains: ['example.com'], allowedDomains: ['safe.example.com'] });
  assert.equal(p.decide('safe.example.com').reason, 'explicit-allowlist'); assert.equal(p.decide('x.safe.example.com').decision, 'allowed'); assert.equal(p.decide('bad.example.com').decision, 'blocked');
});
test('malformed domains and malformed hosts entries are rejected or ignored', () => {
  for (const d of ['', 'a..b', '-bad.example', 'bad_.example', 'x'.repeat(254)]) assert.throws(() => dns.normalizeDomain(d));
  assert.deepEqual([...dns.parseHostsBlocklist('0.0.0.0 -bad.example\n@@||ads.example^')], []);
});
test('DoT framing round trips and rejects invalid lengths', () => {
  assert.deepEqual(transport.parseDotFrame(transport.createDotFrame(query)), query);
  for (const f of [Buffer.from([0]), Buffer.from([0,11,...query]), Buffer.from([0,13,...query])]) assert.throws(() => transport.parseDotFrame(f));
});
test('DNS wire messages enforce minimum and maximum size', () => {
  assert.throws(() => transport.validateDnsMessage(Buffer.alloc(11))); assert.throws(() => transport.validateDnsMessage(Buffer.alloc(65536))); assert.equal(transport.validateDnsMessage(query).length, 12);
});
test('DoH and DoT upstreams require encrypted schemes and reject embedded credentials', () => {
  assert.throws(() => transport.validateUpstream('http://resolver.example/dns-query','doh'));
  assert.throws(() => transport.validateUpstream('https://u:p@resolver.example/dns-query','doh'));
  assert.equal(transport.validateUpstream('https://resolver.example/dns-query','doh').protocol,'https:');
  assert.throws(() => transport.validateUpstream('https://resolver.example','dot'));
  assert.equal(transport.validateUpstream('tls://resolver.example:853','dot').hostname,'resolver.example');
});
test('WireGuard profile renders supplied keys and constrained peer routes', () => {
  const profile = wg.buildClientProfile({ privateKey:key, address:['10.77.0.2/32'], dns:['10.77.0.1'], peer:{publicKey:key,endpoint:'vpn.example.net:51820',allowedIPs:['10.77.0.0/24']} });
  assert.match(profile,/AllowedIPs = 10\.77\.0\.0\/24/); assert.match(profile,/PersistentKeepalive = 25/);
});
test('WireGuard rejects implicit default route, invalid keys, endpoint ports and CIDRs', () => {
  const peer={publicKey:key,endpoint:'vpn.example.net:51820',allowedIPs:['0.0.0.0/0']};
  assert.throws(()=>wg.buildClientProfile({privateKey:key,address:['10.0.0.2/32'],peer}));
  assert.throws(()=>wg.buildClientProfile({privateKey:'bad',address:['10.0.0.2/32'],peer:{...peer,allowedIPs:['10.0.0.0/24']}}));
  assert.throws(()=>wg.buildClientProfile({privateKey:key,address:['bad'],peer:{...peer,allowedIPs:['10.0.0.0/24']}}));
  for (const endpoint of ['host:0','host:70000','bad host:51820']) assert.throws(()=>wg.buildClientProfile({privateKey:key,address:['10.0.0.2/32'],peer:{...peer,endpoint,allowedIPs:['10.0.0.0/24']}}));
});
test('profile secrets are redacted before evidence capture', () => {
  const safe=wg.redactProfile('[Interface]\nPrivateKey = secret\n[Peer]\nPresharedKey = secret2');
  assert.doesNotMatch(safe,/secret/); assert.match(safe,/PrivateKey = \[REDACTED\]/);
});
test('profile builder requires a caller-supplied private key and never creates one', () => {
  assert.throws(()=>wg.buildClientProfile({address:['10.0.0.2/32'],peer:{publicKey:key,endpoint:'host:51820',allowedIPs:['10.0.0.0/24']}}));
});
