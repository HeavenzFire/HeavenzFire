'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Ed25519TrustRegistry } = require('./ed25519_trust_registry.cjs');
const { publishPublicRegistrySnapshot } = require('./ed25519_snapshot_publisher.cjs');

function fixture() {
  const pair = crypto.generateKeyPairSync('ed25519');
  const publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const now = 1_800_000_000_000;
  const registry = new Ed25519TrustRegistry({
    now: () => now,
    trustedKeys: [{
      principalId: 'snapshot-principal', keyId: 'snapshot-key-1',
      publicKey, validFrom: now - 1000, validUntil: now + 100000
    }]
  });
  return { registry, now };
}

test('publishes versioned public-only snapshots through atomic replacement', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-trust-snapshot-'));
  try {
    const target = path.join(tmp, 'trust.json');
    const { registry, now } = fixture();
    const first = publishPublicRegistrySnapshot({
      registry, filePath: target, generation: 1, now: () => now
    });
    const firstBytes = fs.readFileSync(target);
    const firstSnapshot = JSON.parse(firstBytes.toString('utf8'));
    assert.equal(first.generation, 1);
    assert.equal(firstSnapshot.schemaVersion, 1);
    assert.equal(firstSnapshot.generation, 1);
    assert.equal(firstSnapshot.createdAt, now);
    assert.equal(firstSnapshot.entries.length, 1);
    assert.equal(firstBytes.toString('utf8').includes('PRIVATE KEY'), false);
    assert.equal(fs.statSync(target).mode & 0o777, 0o600);

    assert.equal(registry.revoke('snapshot-principal', 'snapshot-key-1'), true);
    const second = publishPublicRegistrySnapshot({
      registry, filePath: target, generation: 2, now: () => now + 1
    });
    const secondSnapshot = JSON.parse(fs.readFileSync(target, 'utf8'));
    assert.equal(second.generation, 2);
    assert.equal(secondSnapshot.entries[0].revoked, true);
    assert.equal(secondSnapshot.generation, 2);
    assert.notEqual(firstSnapshot.entriesSha256, secondSnapshot.entriesSha256);
    assert.equal(fs.readdirSync(tmp).some(name => name.endsWith('.tmp')), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('refuses symlink destinations and symlinked parent directories', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-trust-snapshot-links-'));
  try {
    const { registry, now } = fixture();
    const real = path.join(tmp, 'real.json');
    fs.writeFileSync(real, '{}');
    const link = path.join(tmp, 'linked.json');
    fs.symlinkSync(real, link);
    assert.throws(() => publishPublicRegistrySnapshot({
      registry, filePath: link, generation: 1, now: () => now
    }), /symlink/);

    const linkedDir = path.join(tmp, 'linked-dir');
    fs.symlinkSync(tmp, linkedDir, 'dir');
    assert.throws(() => publishPublicRegistrySnapshot({
      registry, filePath: path.join(linkedDir, 'trust.json'), generation: 1, now: () => now
    }), /symlink/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('refuses generation rollback and concurrent publisher lock contention', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-trust-snapshot-generation-'));
  try {
    const target = path.join(tmp, 'trust.json');
    const { registry, now } = fixture();
    publishPublicRegistrySnapshot({ registry, filePath: target, generation: 2, now: () => now });
    assert.throws(() => publishPublicRegistrySnapshot({
      registry, filePath: target, generation: 1, now: () => now + 1
    }), /generation_not_increasing/);
    fs.writeFileSync(target + '.lock', 'publisher-active');
    assert.throws(() => publishPublicRegistrySnapshot({
      registry, filePath: target, generation: 3, now: () => now + 2
    }), /EEXIST/);
    assert.equal(JSON.parse(fs.readFileSync(target, 'utf8')).generation, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('rejects invalid generation, non-absolute paths and empty trust exports', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-trust-snapshot-invalid-'));
  try {
    const { registry, now } = fixture();
    assert.throws(() => publishPublicRegistrySnapshot({
      registry, filePath: path.join(tmp, 'trust.json'), generation: 0, now: () => now
    }), /generation/);
    assert.throws(() => publishPublicRegistrySnapshot({
      registry, filePath: 'relative.json', generation: 1, now: () => now
    }), /absolute/);
    const empty = { exportPublicRegistry: () => [] };
    assert.throws(() => publishPublicRegistrySnapshot({
      registry: empty, filePath: path.join(tmp, 'empty.json'), generation: 1, now: () => now
    }), /trust_anchor/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
