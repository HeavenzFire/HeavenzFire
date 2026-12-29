'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  GENESIS, createCheckpoint, writeCheckpoint, readCheckpoint,
  verifyCheckpoint, verifyWal
} = require('./checkpoint.js');

const pair = crypto.generateKeyPairSync('ed25519');
const now = Date.parse('2026-12-29T04:00:00.000Z');
const commitSha = 'a'.repeat(40);
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hf-swarm-checkpoint-'));
function fields(overrides = {}) {
  return {
    checkpointId: 'cp-001', parentHash: GENESIS, commitSha, swarmId: 'swarm-test',
    activeDots: 3, ledgerHash: '0'.repeat(64), inferenceCount: 4,
    timestamp: new Date(now).toISOString(), signature: 'placeholder',
    ...overrides
  };
}
function signed(overrides = {}) {
  return createCheckpoint(fields(overrides), pair.privateKey);
}
const verify = (checkpoint, options = {}) =>
  verifyCheckpoint(checkpoint, pair.publicKey, { now, ...options });

test('canonical Ed25519 checkpoint verifies with deterministic SHA-256 ledger hash', () => {
  const checkpoint = signed();
  assert.equal(verify(checkpoint).ok, true);
  assert.match(checkpoint.ledgerHash, /^[a-f0-9]{64}$/);
  assert.equal(verify({ ...checkpoint, activeDots: 9 }).reason, 'ledger_hash_mismatch');
});

test('WAL appends checkpoints and readCheckpoint returns the current head', () => {
  const dir = temp(), walPath = path.join(dir, 'ledger.wal');
  const first = writeCheckpoint(fields(), { privateKey: pair.privateKey, walPath });
  const second = writeCheckpoint(fields({
    checkpointId: 'cp-002', parentHash: first.ledgerHash, inferenceCount: 5,
    timestamp: new Date(now + 1000).toISOString()
  }), { privateKey: pair.privateKey, walPath });
  assert.equal(readCheckpoint(walPath).ledgerHash, second.ledgerHash);
  assert.equal(fs.readFileSync(walPath, 'utf8').trim().split('\n').length, 2);
  assert.equal(verifyWal(walPath, pair.publicKey, { now: now + 1000 }).ok, true);
});

test('stale checkpoint older than 3600 seconds is rejected', () => {
  const checkpoint = signed({ timestamp: new Date(now - 3601000).toISOString() });
  assert.equal(verify(checkpoint).reason, 'checkpoint_stale_or_future');
});

test('forked parent hash is rejected', () => {
  assert.equal(verify(signed(), { expectedParentHash: 'b'.repeat(64) }).reason, 'parent_mismatch');
});

test('signature tampering is rejected', () => {
  const checkpoint = signed();
  checkpoint.signature = Buffer.alloc(64, 7).toString('base64');
  assert.equal(verify(checkpoint).reason, 'signature_invalid');
});

test('inference count cannot regress', () => {
  assert.equal(verify(signed({ inferenceCount: 3 }), { previousInferenceCount: 4 }).reason, 'inference_count_regressed');
  const dir = temp(), walPath = path.join(dir, 'ledger.wal');
  const first = writeCheckpoint(fields(), { privateKey: pair.privateKey, walPath });
  assert.throws(() => writeCheckpoint(fields({
    checkpointId: 'cp-002', parentHash: first.ledgerHash, inferenceCount: 2
  }), { privateKey: pair.privateKey, walPath }), /inference_count_regressed/);
});

test('activeDots is bounded to 0..10000', () => {
  assert.throws(() => createCheckpoint(fields({ activeDots: 10001 }), pair.privateKey), /active_dots/);
  assert.throws(() => createCheckpoint(fields({ activeDots: -1 }), pair.privateKey), /active_dots/);
});

test('WAL detects a fork or tampered record during full-chain verification', () => {
  const dir = temp(), walPath = path.join(dir, 'ledger.wal');
  const first = writeCheckpoint(fields(), { privateKey: pair.privateKey, walPath });
  writeCheckpoint(fields({ checkpointId: 'cp-002', parentHash: first.ledgerHash, inferenceCount: 5 }), { privateKey: pair.privateKey, walPath });
  const lines = fs.readFileSync(walPath, 'utf8').trim().split('\n');
  const tampered = JSON.parse(lines[1]); tampered.activeDots = 8;
  lines[1] = JSON.stringify(tampered);
  fs.writeFileSync(walPath, lines.join('\n') + '\n');
  assert.equal(verifyWal(walPath, pair.publicKey, { now }).reason, 'ledger_hash_mismatch');
});
