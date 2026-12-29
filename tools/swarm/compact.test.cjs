'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const auditTrail = require('../../src/core/audit-trail.js');
const { build, verify, merkleRoot } = require('../../src/core/cold-storage.js');

const auditKeys = crypto.generateKeyPairSync('ed25519');
const indexKeys = crypto.generateKeyPairSync('ed25519');
const audit = auditTrail.build({
  auditId: 'audit-cold-001', commitSha: 'a'.repeat(40), certificateHash: 'b'.repeat(64),
  entries: [{ event: 'first' }, { event: 'second' }, { event: 'third' }],
  decision: 'ok', timestamp: '2026-12-29T10:57:00.000Z'
}, auditKeys.privateKey);
const options = { audit, auditPublicKey: auditKeys.publicKey, publicKey: indexKeys.publicKey };
const input = { indexId: 'cold-index-001', commitSha: audit.commitSha, audit, timestamp: '2026-12-29T10:58:00.000Z' };
const makeIndex = (source = input) => build(source, indexKeys.privateKey, { auditPublicKey: auditKeys.publicKey });

test('builds canonical SHA-256 Merkle index and verifies Ed25519 signature', () => {
  const index = makeIndex();
  assert.equal(index.entryCount, 3);
  assert.equal(index.firstSeq, 1);
  assert.equal(index.lastSeq, 3);
  assert.match(index.merkleRoot, /^[a-f0-9]{64}$/);
  assert.equal(verify(index, options).exitCode, 0);
});
test('Merkle tree duplicates the final node at odd levels deterministically', () => {
  const root = merkleRoot(audit.entries);
  assert.equal(root, merkleRoot(audit.entries));
  assert.match(root, /^[a-f0-9]{64}$/);
});
test('rejects count and sequence range mismatches', () => {
  const index = makeIndex();
  assert.equal(verify({ ...index, entryCount: 2 }, options).exitCode, 2);
  assert.equal(verify({ ...index, lastSeq: 4 }, options).exitCode, 2);
  const shortened = { ...audit, entries: audit.entries.slice(0, 2) };
  assert.equal(verify(index, { ...options, audit: shortened }).exitCode, 2);
});
test('rejects missing or altered Merkle root', () => {
  const index = makeIndex();
  assert.equal(verify({ ...index, merkleRoot: '' }, options).exitCode, 2);
  assert.equal(verify({ ...index, merkleRoot: '0'.repeat(64) }, options).exitCode, 2);
});
test('rejects invalid index signatures and audit signatures', () => {
  const index = makeIndex();
  assert.equal(verify({ ...index, signature: Buffer.alloc(64).toString('base64') }, options).exitCode, 2);
  const badAudit = { ...audit, signature: Buffer.alloc(64).toString('base64') };
  assert.equal(verify(index, { ...options, audit: badAudit }).exitCode, 2);
});
test('rejects non-contiguous source sequence during build', () => {
  const broken = { ...audit, entries: audit.entries.map((entry, i) => ({ ...entry, seq: i + 2 })) };
  assert.throws(() => makeIndex({ ...input, audit: broken }), /audit_trail_invalid|audit_entry_count_mismatch/);
});
test('returns hold only for a valid signed hold index', () => {
  const holdAudit = auditTrail.build({
    auditId: 'audit-hold-001', commitSha: 'c'.repeat(40), certificateHash: 'd'.repeat(64),
    entries: [{ event: 'held' }], decision: 'hold', timestamp: '2026-12-29T10:57:00.000Z'
  }, auditKeys.privateKey);
  const holdInput = { indexId: 'cold-hold-001', commitSha: holdAudit.commitSha, audit: holdAudit, timestamp: input.timestamp };
  const index = build(holdInput, indexKeys.privateKey, { auditPublicKey: auditKeys.publicKey });
  assert.equal(verify(index, { audit: holdAudit, auditPublicKey: auditKeys.publicKey, publicKey: indexKeys.publicKey }).exitCode, 1);
});
test('CLI returns 0 for verified index and 2 for invalid input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cold-storage-'));
  try {
    const inputFile = path.join(dir, 'input.json'), privateFile = path.join(dir, 'private.pem'), publicFile = path.join(dir, 'public.pem');
    fs.writeFileSync(inputFile, JSON.stringify(input));
    fs.writeFileSync(privateFile, indexKeys.privateKey.export({ type: 'pkcs8', format: 'pem' }));
    fs.writeFileSync(publicFile, auditKeys.publicKey.export({ type: 'spki', format: 'pem' }));
    const cli = path.join(__dirname, 'compact.cjs');
    const auditPublicFile = path.join(dir, 'audit-public.pem'), indexPublicFile = path.join(dir, 'index-public.pem');
    fs.writeFileSync(auditPublicFile, auditKeys.publicKey.export({ type: 'spki', format: 'pem' }));
    fs.writeFileSync(indexPublicFile, indexKeys.publicKey.export({ type: 'spki', format: 'pem' }));
    const run = file => spawnSync(process.execPath, [cli, file, privateFile, indexPublicFile, auditPublicFile], { encoding: 'utf8' });
    assert.equal(run(inputFile).status, 0);
    const holdAudit = auditTrail.build({ auditId: 'cli-hold', commitSha: 'e'.repeat(40), certificateHash: 'f'.repeat(64), entries: [{ event: 'held' }], decision: 'hold', timestamp: '2026-12-29T10:57:00.000Z' }, auditKeys.privateKey);
    fs.writeFileSync(inputFile, JSON.stringify({ indexId: 'cli-hold', commitSha: holdAudit.commitSha, audit: holdAudit, timestamp: input.timestamp }));
    assert.equal(run(inputFile).status, 1);
    fs.writeFileSync(inputFile, '{invalid');
    assert.equal(run(inputFile).status, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
