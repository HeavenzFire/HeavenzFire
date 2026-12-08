'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAuditLedger, verifyAuditLedger } = require('./gtie-audit.cjs');

test('audit ledger appends a verifiable hash chain without storing prompt text', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtie-audit-'));
  const file = path.join(dir, 'events.jsonl');
  try {
    const ledger = createAuditLedger(file);
    const event = { type: 'route', taskHash: 'a'.repeat(64), lane: 'lane-02', algorithm: 'gtie-gyroid-torus-v1' };
    const first = ledger.append(event);
    const second = ledger.append({ ...event, type: 'inference', lane: 'lane-03' });
    assert.equal(first.sequence, 1);
    assert.equal(second.sequence, 2);
    assert.equal(second.previousHash, first.hash);
    assert.deepEqual(ledger.verify(), { valid: true, count: 2, lastHash: second.hash });
    assert.equal(fs.readFileSync(file, 'utf8').includes('prompt text'), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('audit ledger detects modified records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtie-audit-'));
  const file = path.join(dir, 'events.jsonl');
  try {
    const ledger = createAuditLedger(file);
    ledger.append({ type: 'route', taskHash: 'b'.repeat(64), lane: 'lane-01', algorithm: 'gtie-gyroid-torus-v1' });
    const line = fs.readFileSync(file, 'utf8').replace('lane-01', 'lane-09');
    fs.writeFileSync(file, line, 'utf8');
    assert.equal(verifyAuditLedger(file).valid, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('audit verifier rejects unexpected fields and blank records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtie-audit-'));
  const file = path.join(dir, 'events.jsonl');
  try {
    const ledger = createAuditLedger(file);
    ledger.append({ type: 'route', taskHash: 'c'.repeat(64), lane: 'lane-01', algorithm: 'gtie-gyroid-torus-v1' });
    const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
    entry.unverified = true;
    fs.writeFileSync(file, JSON.stringify(entry) + '\n', 'utf8');
    assert.equal(verifyAuditLedger(file).valid, false);
    fs.writeFileSync(file, '\n', 'utf8');
    assert.equal(verifyAuditLedger(file).valid, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('audit append rejects malformed lane identifiers', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtie-audit-'));
  try {
    const ledger = createAuditLedger(path.join(dir, 'events.jsonl'));
    assert.throws(() => ledger.append({
      type: 'route', taskHash: 'd'.repeat(64), lane: 'fake-lane', algorithm: 'gtie-gyroid-torus-v1'
    }), /invalid_audit_event/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
