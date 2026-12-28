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
  const ledger = createIntegrityLedger({ directory, key: KEY });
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
  const ledger = createIntegrityLedger({ directory, key: KEY });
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
  const ledger = createIntegrityLedger({ directory, key: KEY });
  ledger.append('runtime.started', { pid: 10 });
  ledger.append('tool.call', { name: 'write_file' });
  const lines = fs.readFileSync(ledger.chainPath, 'utf8').trimEnd().split('\n');
  fs.writeFileSync(ledger.chainPath, lines[0] + '\n');
  assert.throws(() => createIntegrityLedger({ directory, key: KEY }), /integrity_chain_rollback_or_anchor_mismatch/);
});

test('integrity ledger rejects wrong keys and malformed anchors', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY });
  ledger.append('runtime.started', { pid: 10 });
  assert.throws(() => createIntegrityLedger({ directory, key: Buffer.alloc(32, 0x6b) }), /integrity_chain_authentication_failed|integrity_anchor_authentication_failed/);
  fs.writeFileSync(ledger.anchorPath, '{"schema":"bad"}\n');
  assert.throws(() => createIntegrityLedger({ directory, key: KEY }), /integrity_anchor_authentication_failed/);
});

test('integrity ledger recovers a crash after durable append but before anchor advance', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY });
  ledger.append('runtime.started', { pid: 10 });
  const anchor = fs.readFileSync(ledger.anchorPath, 'utf8');
  ledger.append('tool.call', { name: 'read_file' });
  fs.writeFileSync(ledger.anchorPath, anchor);
  const recovered = createIntegrityLedger({ directory, key: KEY });
  assert.equal(recovered.status().sequence, 2);
  assert.equal(recovered.verify().sequence, 2);
});

test('integrity ledger rejects missing half of chain-anchor pair and unsafe files', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY });
  ledger.append('runtime.started', { pid: 10 });
  fs.unlinkSync(ledger.chainPath);
  assert.throws(() => createIntegrityLedger({ directory, key: KEY }), /integrity_chain_anchor_pair_missing/);
  assert.throws(() => createIntegrityLedger({ directory, key: Buffer.alloc(8) }), /integrity_key_too_short/);
});
