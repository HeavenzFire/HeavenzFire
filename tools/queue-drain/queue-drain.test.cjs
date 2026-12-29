'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const q = require('./queue-drain.cjs');

const NOW = Date.parse('2026-12-29T20:00:00.000Z');
function run(id, name, status = 'queued', updated = '2026-12-29T19:00:00.000Z') {
  return { id, name, status, created_at: '2026-12-29T18:00:00.000Z', updated_at: updated, head_branch: 'hardbake/local-orchestrator-dots', path: '.github/workflows/example.yml' };
}

test('classifies P0 launch/cascade/sweep, P1 native/dots, P2 other', () => {
  assert.equal(q.classify({ name: 'Launch 10k Logical Dots' }), 'P0');
  assert.equal(q.classify({ name: 'Dots Cascade 10000' }), 'P0');
  assert.equal(q.classify({ name: 'Latest-wins sweep' }), 'P0');
  assert.equal(q.classify({ name: 'Native runtime tests' }), 'P1');
  assert.equal(q.classify({ name: 'Dots maintenance' }), 'P1');
  assert.equal(q.classify({ name: 'Docs lint' }), 'P2');
});

test('filters inactive statuses and sorts deterministically by priority then age then id', () => {
  const input = [run(9, 'Docs lint'), run(8, 'Native build'), run(7, 'Launch 10k', 'queued', '2026-12-29T18:00:00Z'), run(6, 'Launch cascade', 'pending', '2026-12-29T19:00:00Z'), run(5, 'Cancelled task', 'completed')];
  const receipt = q.createReceipt(input, { now: NOW, repository: 'o/r', branch: 'b' });
  assert.deepEqual(receipt.runs.map(x => x.id), [7, 6, 8, 9]);
  assert.equal(receipt.summary.total, 4);
});

test('stale is strictly older than 12 hours and report-only', () => {
  const edge = run(1, 'Launch', 'queued', '2026-12-29T08:00:00.000Z');
  const old = run(2, 'Launch', 'queued', '2026-12-29T07:59:59.999Z');
  const receipt = q.createReceipt([edge, old], { now: NOW, repository: 'o/r', branch: 'b' });
  assert.deepEqual(receipt.runs.map(x => x.stale), [true, false]);
  assert.equal(receipt.summary.stale, 1);
});

test('receipt v1 validates SHA-256 and detects tampering', () => {
  const receipt = q.createReceipt([run(1, 'Launch')], { now: NOW, repository: 'o/r', branch: 'b' });
  assert.deepEqual(q.validateReceipt(receipt).errors, []);
  const changed = structuredClone(receipt);
  changed.runs[0].name = 'tampered';
  assert.ok(q.validateReceipt(changed).errors.includes('sha256_mismatch'));
});

test('optional Ed25519 signature verifies and wrong key is rejected', () => {
  const receipt = q.createReceipt([run(1, 'Dots')], { now: NOW, repository: 'o/r', branch: 'b' });
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const payload = { ...receipt };
  delete payload.integrity;
  const signedPayload = { ...payload, integrity: { sha256: receipt.integrity.sha256 } };
  receipt.integrity.signature = { algorithm: 'Ed25519', value: crypto.sign(null, Buffer.from(q.canonical(signedPayload)), privateKey).toString('base64') };
  assert.equal(q.validateReceipt(receipt, { publicKey }).valid, true);
  const other = crypto.generateKeyPairSync('ed25519').publicKey;
  assert.equal(q.validateReceipt(receipt, { publicKey: other }).valid, false);
  assert.ok(q.validateReceipt(receipt).errors.includes('signature_public_key_required'));
});

test('malformed schema and duplicate run IDs are rejected', () => {
  const receipt = q.createReceipt([run(1, 'Launch'), run(1, 'Dots')], { now: NOW, repository: 'o/r', branch: 'b' });
  assert.ok(q.validateReceipt(receipt).errors.includes('run_id_invalid_or_duplicate'));
  const bad = { ...receipt, schema: 'v0' };
  assert.ok(q.validateReceipt(bad).errors.includes('schema_invalid'));
});

test('10k deterministic active run collection has stable ordering and valid receipt', () => {
  const runs = Array.from({ length: 10000 }, (_, i) => run(i + 1, i % 3 === 0 ? 'Launch worker' : i % 3 === 1 ? 'Dots worker' : 'Docs worker', 'queued', new Date(NOW - (i % 1000) * 1000).toISOString()));
  const a = q.createReceipt(runs, { now: NOW, repository: 'o/r', branch: 'b' });
  const b = q.createReceipt([...runs].reverse(), { now: NOW, repository: 'o/r', branch: 'b' });
  assert.equal(a.integrity.sha256, b.integrity.sha256);
  assert.equal(a.summary.total, 10000);
  assert.equal(q.validateReceipt(a).valid, true);
});


test('CLI exit codes distinguish clean, stale, invalid receipt, and usage', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-drain-'));
  try {
    const fixture = path.join(dir, 'runs.json');
    const clean = run(1, 'Docs lint', 'queued', new Date(NOW - 1000).toISOString());
    const stale = run(2, 'Launch worker', 'queued', new Date(NOW - 13 * 60 * 60 * 1000).toISOString());
    fs.writeFileSync(fixture, JSON.stringify([clean]));
    const script = path.join(__dirname, 'queue-drain.cjs');
    const base = ['--repo', 'o/r', '--branch', 'b', '--input', fixture, '--now', new Date(NOW).toISOString()];
    assert.equal(spawnSync(process.execPath, [script, ...base], { encoding: 'utf8' }).status, 0);
    fs.writeFileSync(fixture, JSON.stringify([stale]));
    assert.equal(spawnSync(process.execPath, [script, ...base], { encoding: 'utf8' }).status, 1);
    const invalid = path.join(dir, 'invalid.json');
    fs.writeFileSync(invalid, JSON.stringify({ schema: 'wrong' }));
    assert.equal(spawnSync(process.execPath, [script, '--verify', invalid], { encoding: 'utf8' }).status, 3);
    assert.equal(spawnSync(process.execPath, [script, '--repo'], { encoding: 'utf8' }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
