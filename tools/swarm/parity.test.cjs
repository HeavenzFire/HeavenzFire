'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const parity = require('../../src/core/capability-parity.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  proofHash: 'b'.repeat(64),
  capabilities: [
    { name: 'chat', status: 'supported' },
    { name: 'tools', status: 'supported' }
  ],
  parityScore: 0.95,
  decision: 'ok',
  timestamp: '2026-12-29T11:15:00.000Z'
};

function make(overrides = {}) {
  return parity.build({ ...base, ...overrides }, keys.privateKey);
}

test('builds a canonical signed registry and verifies parity at or above threshold', () => {
  const registry = make();
  assert.equal(registry.registryId, parity.sha256({
    commitSha: base.commitSha, proofHash: base.proofHash,
    capabilities: base.capabilities, parityScore: base.parityScore,
    decision: base.decision, timestamp: base.timestamp
  }));
  assert.equal(parity.verify(registry, keys.publicKey).exitCode, 0);
  assert.equal(parity.verify(registry, keys.publicKey).decision, 'ok');
});

test('sorts capabilities canonically before signing', () => {
  const registry = make({ capabilities: [...base.capabilities].reverse() });
  assert.deepEqual(registry.capabilities.map(item => item.name), ['chat', 'tools']);
  assert.equal(parity.verify(registry, keys.publicKey).exitCode, 0);
});

test('returns hold below 0.90 while preserving a valid signature', () => {
  const registry = make({ parityScore: 0.89, decision: 'hold' });
  const result = parity.verify(registry, keys.publicKey);
  assert.equal(result.exitCode, 1);
  assert.equal(result.reason, 'parity_below_threshold');
});

test('rejects below-threshold ok decisions during build', () => {
  assert.throws(() => make({ parityScore: 0.89 }), /parity_registry_metadata_invalid/);
});

test('rejects duplicate capability names during build and verify', () => {
  const duplicate = { name: 'chat', status: 'missing' };
  assert.throws(() => make({ capabilities: [...base.capabilities, duplicate] }), /duplicate_capability_name/);
  const registry = make();
  registry.capabilities.push({ name: 'chat', status: 'missing' });
  assert.equal(parity.verify(registry, keys.publicKey).exitCode, 2);
});

test('rejects malformed capability entries', () => {
  for (const capabilities of [
    [{ name: '', status: 'supported' }],
    [{ name: 'chat', status: '' }],
    [{ name: 'chat', status: ' supported' }],
    [{ name: 'chat', status: 'supported', extra: true }]
  ]) {
    assert.throws(() => make({ capabilities }), /invalid_capability_entry/);
  }
});

test('rejects malformed commit, proof hash, score, decision, and timestamp', () => {
  for (const overrides of [
    { commitSha: 'bad' }, { proofHash: 'z'.repeat(64) },
    { parityScore: -0.01 }, { parityScore: 1.01 }, { parityScore: NaN },
    { decision: 'unknown' }, { timestamp: 'not-a-date' }
  ]) {
    assert.throws(() => make(overrides), /parity_registry_metadata_invalid/);
  }
});

test('rejects a changed or wrong-key signature', () => {
  const registry = make();
  registry.signature = Buffer.alloc(64).toString('base64');
  assert.equal(parity.verify(registry, keys.publicKey).reason, 'signature_invalid');
  const other = crypto.generateKeyPairSync('ed25519');
  assert.equal(parity.verify(make(), other.publicKey).exitCode, 2);
});

test('rejects modified evidence, unknown fields, and noncanonical capability order', () => {
  const changed = make();
  changed.proofHash = 'c'.repeat(64);
  assert.equal(parity.verify(changed, keys.publicKey).exitCode, 2);
  const extra = make();
  extra.extra = true;
  assert.equal(parity.verify(extra, keys.publicKey).exitCode, 2);
  const reordered = make();
  reordered.capabilities.reverse();
  assert.equal(parity.verify(reordered, keys.publicKey).reason, 'capabilities_not_canonical');
});

test('rejects registry identity mismatch', () => {
  const registry = make();
  registry.registryId = 'f'.repeat(64);
  assert.equal(parity.verify(registry, keys.publicKey).reason, 'registry_hash_mismatch');
});

test('CLI exits 0 for ok, 1 for hold, and 2 for invalid input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-registry-'));
  try {
    const registryPath = path.join(dir, 'registry.json');
    const keyPath = path.join(dir, 'public.pem');
    const cliPath = path.resolve(__dirname, 'parity.cjs');
    fs.writeFileSync(keyPath, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const run = registry => {
      fs.writeFileSync(registryPath, JSON.stringify(registry));
      return spawnSync(process.execPath, [cliPath, registryPath, keyPath], { encoding: 'utf8' });
    };
    assert.equal(run(make()).status, 0);
    assert.equal(run(make({ parityScore: 0.89, decision: 'hold' })).status, 1);
    fs.writeFileSync(registryPath, '{invalid');
    assert.equal(spawnSync(process.execPath, [cliPath, registryPath, keyPath], { encoding: 'utf8' }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
