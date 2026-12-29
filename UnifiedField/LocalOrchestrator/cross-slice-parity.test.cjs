'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createWalCompactor } = require('./wal-compaction.cjs');
const { createAuditLedger } = require('./audit-ledger.cjs');
const { createReplayQuarantine } = require('./replay-quarantine.cjs');
const { runCrossSliceParity } = require('./cross-slice-parity.cjs');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-cross-slice-'));
  const keys = crypto.generateKeyPairSync('ed25519');
  const audit = createAuditLedger({
    filePath: path.join(root, 'audit.wal.jsonl'),
    privateKey: keys.privateKey,
    publicKey: keys.publicKey,
    compactRecords: 10000
  });
  const quarantine = createReplayQuarantine({
    filePath: path.join(root, 'quarantine.jsonl'),
    auditLedger: audit
  });
  const compactor = createWalCompactor({
    filePath: path.join(root, 'events.jsonl'),
    compactRecords: 10000,
    compactBytes: 1024 * 1024
  });
  return { root, audit, quarantine, compactor, cleanup() { fs.rmSync(root, { recursive: true, force: true }); } };
}

const reducer = (state, event, context) => ({
  total: (state.total || 0) + event.value,
  random: [...(state.random || []), context.random()],
  times: [...(state.times || []), context.now()]
});
const events = Array.from({ length: 20 }, (_, index) => ({
  sequence: index + 1,
  type: 'increment',
  value: index + 1
}));

test('cross-slice parity passes migration, offline/online replay, canary, dry-run and audit chain', () => {
  const f = fixture();
  try {
    for (const event of events) f.compactor.append({ ...event });
    const legacyDocument = {
      schemaVersion: 1,
      payload: { id: 'legacy-state', state: { total: 210, status: 'ready' } },
      extensionField: { preserved: true }
    };
    const result = runCrossSliceParity({
      legacyDocument,
      events,
      reducer,
      seed: 77,
      epochMs: 1700000000000,
      canaryGates: {
        smokePassed: true,
        healthPassed: true,
        errorBudgetRemaining: 0.9,
        minimumErrorBudgetRemaining: 0.2
      },
      auditLedger: f.audit,
      quarantine: f.quarantine,
      compactor: f.compactor
    });
    assert.equal(result.passed, true);
    assert.equal(result.migrationParity, true);
    assert.equal(result.offlineOnlineParity, true);
    assert.equal(result.canaryDeterministic, true);
    assert.equal(result.canaryDecision, 'PROMOTE');
    assert.equal(result.dryRunZeroMutation, true);
    assert.equal(result.auditChain.valid, true);
    assert.equal(result.auditChain.count, 4);
    assert.equal(f.quarantine.size(), 0);
  } finally {
    f.cleanup();
  }
});

test('offline/online hash mismatch is quarantined and causes parity failure', () => {
  const f = fixture();
  try {
    const divergent = events.map(event => ({ ...event }));
    divergent[7].value += 1;
    const result = runCrossSliceParity({
      legacyDocument: { schemaVersion: 1, payload: { id: 'legacy', state: { ok: true } } },
      events,
      offlineEvents: events,
      onlineEvents: divergent,
      reducer,
      auditLedger: f.audit,
      quarantine: f.quarantine,
      compactor: f.compactor
    });
    assert.equal(result.migrationParity, true);
    assert.equal(result.offlineOnlineParity, false);
    assert.equal(result.passed, false);
    assert.equal(f.quarantine.isQuarantined('cross-slice-parity:offline-online-replay'), true);
    assert.equal(f.quarantine.get('cross-slice-parity:offline-online-replay').reason, 'offline_online_state_hash_mismatch');
    assert.equal(result.auditChain.valid, true);
  } finally {
    f.cleanup();
  }
});

test('canary parity deterministically records rollback when any gate fails', () => {
  const f = fixture();
  try {
    const result = runCrossSliceParity({
      legacyDocument: { schemaVersion: 1, payload: { id: 'legacy', state: { ok: true } } },
      events,
      reducer,
      canaryGates: {
        smokePassed: true,
        healthPassed: false,
        errorBudgetRemaining: 1,
        minimumErrorBudgetRemaining: 0.2
      },
      auditLedger: f.audit,
      quarantine: f.quarantine,
      compactor: f.compactor
    });
    assert.equal(result.canaryDecision, 'ROLLBACK');
    assert.equal(result.canaryDeterministic, true);
    assert.equal(result.passed, true);
  } finally {
    f.cleanup();
  }
});
