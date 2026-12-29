'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { build, verify } = require('../../src/core/audit-trail.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  auditId: 'audit-test-001',
  commitSha: 'a'.repeat(40),
  certificateHash: 'b'.repeat(64),
  entries: [{ event: { type: 'cutover', status: 'complete' } }, { event: 'deployment_verified' }],
  decision: 'ok',
  timestamp: '2026-12-29T10:57:00.000Z'
};
const signed = (overrides = {}) => build({ ...base, ...overrides }, keys.privateKey);
const options = { publicKey: keys.publicKey };

test('builds canonical versioned Ed25519 audit and verifies all chained entry hashes', () => {
  const audit = signed();
  assert.equal(audit.entries[0].seq, 1);
  assert.equal(audit.entries[1].seq, 2);
  assert.match(audit.entries[0].hash, /^[a-f0-9]{64}$/);
  assert.equal(verify(audit, options).exitCode, 0);
  assert.match(verify(audit, options).auditHash, /^[a-f0-9]{64}$/);
});
test('rejects sequence gaps and duplicate sequence numbers', () => {
  for (const seqs of [[1, 3], [1, 1], [2, 3]]) {
    const audit = signed();
    audit.entries.forEach((entry, i) => { entry.seq = seqs[i]; });
    assert.equal(verify(audit, options).exitCode, 2);
  }
});
test('rejects missing or malformed entry hashes and broken hash chains', () => {
  const missing = signed();
  delete missing.entries[0].hash;
  assert.equal(verify(missing, options).exitCode, 2);
  const malformed = signed();
  malformed.entries[0].hash = 'not-a-hash';
  assert.equal(verify(malformed, options).exitCode, 2);
  const changed = signed();
  changed.entries[0].event = 'tampered';
  assert.equal(verify(changed, options).exitCode, 2);
});
test('rejects invalid signatures and signed payload tampering', () => {
  const invalid = signed();
  invalid.signature = Buffer.alloc(64).toString('base64');
  assert.equal(verify(invalid, options).exitCode, 2);
  const tampered = signed();
  tampered.certificateHash = 'c'.repeat(64);
  assert.equal(verify(tampered, options).exitCode, 2);
});
test('returns hold only for a valid signed hold decision', () => {
  assert.equal(verify(signed({ decision: 'hold' }), options).exitCode, 1);
});
test('rejects malformed audit schema and empty trails', () => {
  assert.equal(verify(null, options).exitCode, 2);
  assert.equal(verify(signed({ entries: [] }), options).exitCode, 2);
  assert.equal(verify({ ...signed(), extra: true }, options).exitCode, 2);
});
test('CLI returns 0 ok, 1 hold, and 2 invalid', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-trail-'));
  try {
    const input = path.join(dir, 'audit.json');
    const key = path.join(dir, 'public.pem');
    fs.writeFileSync(key, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const run = audit => {
      fs.writeFileSync(input, JSON.stringify(audit));
      return spawnSync(process.execPath, [path.join(__dirname, 'audit.cjs'), input, key], { encoding: 'utf8' });
    };
    assert.equal(run(signed()).status, 0);
    assert.equal(run(signed({ decision: 'hold' })).status, 1);
    assert.equal(run({ malformed: true }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
