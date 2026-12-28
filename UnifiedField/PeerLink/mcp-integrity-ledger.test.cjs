'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createIntegrityLedger } = require('./mcp-integrity-ledger.cjs');

const KEY = Buffer.alloc(32, 0x5a);

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-integrity-ledger-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test('integrity ledger initializes, chains, and verifies sequential events', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  assert.deepEqual(ledger.status(), { verified: true, sequence: 0, headHash: '0'.repeat(64) });
  ledger.append('runtime.started', { pid: 10, mode: 'test' });
  const first = ledger.status();
  ledger.append('tool.call', { name: 'read_file', outcome: 'success' });
  const second = ledger.verify();
  assert.equal(second.sequence, 2);
  assert.notEqual(second.headHash, first.headHash);
});

test('integrity ledger rejects modified event payloads', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  ledger.append('runtime.started', { pid: 10 });
  const lines = fs.readFileSync(ledger.chainPath, 'utf8').trimEnd().split('\n');
  const record = JSON.parse(lines[0]);
  record.details.pid = 999;
  lines[0] = JSON.stringify(record);
  fs.writeFileSync(ledger.chainPath, lines.join('\n') + '\n');
  assert.throws(() => createIntegrityLedger({ directory, key: KEY }), /integrity_chain_authentication_failed/);
});

test('integrity ledger rejects chain truncation and rollback', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  ledger.append('runtime.started', { pid: 10 });
  ledger.append('tool.call', { name: 'write_file' });
  const lines = fs.readFileSync(ledger.chainPath, 'utf8').trimEnd().split('\n');
  fs.writeFileSync(ledger.chainPath, lines[0] + '\n');
  assert.throws(() => createIntegrityLedger({ directory, key: KEY }), /integrity_chain_rollback_or_anchor_mismatch/);
});

test('integrity ledger rejects wrong keys and malformed anchors', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  ledger.append('runtime.started', { pid: 10 });
  assert.throws(() => createIntegrityLedger({ directory, key: Buffer.alloc(32, 0x6b) }), /integrity_chain_authentication_failed|integrity_anchor_authentication_failed/);
  fs.writeFileSync(ledger.anchorPath, '{"schema":"bad"}\n');
  assert.throws(() => createIntegrityLedger({ directory, key: KEY }), /integrity_anchor_authentication_failed/);
});

test('integrity ledger recovers a crash after durable append but before anchor advance', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  ledger.append('runtime.started', { pid: 10 });
  const anchor = fs.readFileSync(ledger.anchorPath, 'utf8');
  ledger.append('tool.call', { name: 'read_file' });
  fs.writeFileSync(ledger.anchorPath, anchor);
  const recovered = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  assert.equal(recovered.status().sequence, 2);
  assert.equal(recovered.verify().sequence, 2);
});

test('integrity ledger rejects missing half of chain-anchor pair and unsafe files', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  ledger.append('runtime.started', { pid: 10 });
  fs.unlinkSync(ledger.chainPath);
  assert.throws(() => createIntegrityLedger({ directory, key: KEY }), /integrity_chain_anchor_pair_missing/);
  assert.throws(() => createIntegrityLedger({ directory, key: Buffer.alloc(8) }), /integrity_key_too_short/);
});

test('missing chain is recovered only from an authenticated empty anchor and preserves its hash', t => {
  const directory = fixture(t);
  const initial = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  const anchorBefore = fs.readFileSync(initial.anchorPath, 'utf8');
  const anchorHashBefore = JSON.parse(anchorBefore).headHash;
  fs.unlinkSync(initial.chainPath);
  assert.throws(() => createIntegrityLedger({ directory, key: KEY, allowRecovery: false }), /recovery_requires_authentication/);
  const recovered = createIntegrityLedger({ directory, key: KEY, allowRecovery: true });
  assert.equal(recovered.status().headHash, anchorHashBefore);
  assert.equal(fs.readFileSync(recovered.anchorPath, 'utf8'), anchorBefore);
  assert.equal(fs.readFileSync(recovered.chainPath, 'utf8'), '');
});

test('missing anchor is recreated only after authenticating the surviving chain', t => {
  const directory = fixture(t);
  const initial = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  initial.append('runtime.started', { pid: 42 });
  const headBefore = initial.status().headHash;
  fs.unlinkSync(initial.anchorPath);
  assert.throws(() => createIntegrityLedger({ directory, key: KEY, allowRecovery: false }), /recovery_requires_authentication/);
  const recovered = createIntegrityLedger({ directory, key: KEY, allowRecovery: true });
  assert.equal(recovered.status().headHash, headBefore);
  const anchor = JSON.parse(fs.readFileSync(recovered.anchorPath, 'utf8'));
  assert.equal(anchor.headHash, headBefore);
  assert.equal(anchor.sequence, 1);
});

test('both missing integrity files are not silently reinitialized during recovery', t => {
  const directory = fixture(t);
  const initial = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  fs.unlinkSync(initial.chainPath);
  fs.unlinkSync(initial.anchorPath);
  assert.throws(() => createIntegrityLedger({ directory, key: KEY, allowRecovery: true }), /integrity_chain_anchor_pair_missing/);
});

test('authenticated recovery rejects an invalid surviving anchor and a wrong key', t => {
  const directory = fixture(t);
  const initial = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  fs.unlinkSync(initial.chainPath);
  fs.writeFileSync(initial.anchorPath, JSON.stringify({ schema: 'bad', sequence: 0, headHash: '0'.repeat(64), mac: '0'.repeat(64) }));
  assert.throws(() => createIntegrityLedger({ directory, key: KEY, allowRecovery: true }), /integrity_chain_recovery_requires_authenticated_backup/);
  assert.throws(() => createIntegrityLedger({ directory, key: Buffer.alloc(32, 0x6b), allowRecovery: true }), /integrity_anchor_authentication_failed|integrity_chain_recovery_requires_authenticated_backup/);
});

test('authenticated recovery does not rewrite an already-valid anchor', t => {
  const directory = fixture(t);
  const initial = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  initial.append('runtime.started', { pid: 77 });
  const before = fs.readFileSync(initial.anchorPath, 'utf8');
  const verified = createIntegrityLedger({ directory, key: KEY, allowRecovery: true });
  assert.deepEqual(verified.status(), initial.status());
  assert.equal(fs.readFileSync(verified.anchorPath, 'utf8'), before);
});
