'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const policy = require('./error-logic-containment.cjs');

function record(containment = {}) {
  return {
    schema: 'heavenzfire.shared-task.v1',
    taskId: 'simulation-record-001',
    source: 'error-logic-sandbox',
    goal: 'A textual simulation record; never an executable instruction.',
    status: 'proposed',
    approvalState: 'pending',
    evidence: [],
    metadata: { containment: {
      domain: 'error_logic',
      classification: 'contained_simulation',
      execution: 'denied',
      network: 'denied',
      externalExport: 'denied',
      authority: 'none',
      ...containment
    } }
  };
}

test('recognizes a correctly marked Error Logic simulation record', () => {
  const value = record();
  assert.equal(policy.isErrorLogicRecord(value), true);
  assert.equal(policy.validateErrorLogicMarker(value), true);
});

test('fails closed when any containment invariant is missing or weakened', () => {
  for (const marker of [
    { execution: 'allowed' },
    { network: 'allowed' },
    { externalExport: 'allowed' },
    { authority: 'operator' },
    { classification: 'operational' },
    { execution: undefined }
  ]) {
    assert.throws(() => policy.validateErrorLogicMarker(record(marker)), /complete contained-simulation deny policy/);
  }
});

test('blocks contained records from shared task ingress', () => {
  assert.throws(() => policy.assertSharedTaskIngressAllowed(record()), /forbidden from shared-task ingress/);
});

test('blocks execution, networking, and external export', () => {
  assert.throws(() => policy.assertExecutionAllowed(record()), /execution is denied/);
  assert.throws(() => policy.assertNetworkAllowed(record()), /network access is denied/);
  assert.throws(() => policy.assertExternalExportAllowed(record()), /external export is denied/);
});

test('does not misclassify ordinary Unified Field task records', () => {
  const ordinary = {
    metadata: { containment: { domain: 'ordinary_work' } }
  };
  assert.equal(policy.assertSharedTaskIngressAllowed(ordinary), true);
  assert.equal(policy.assertExecutionAllowed(ordinary), true);
});


test('fails closed on Error Logic and emulator source identifiers without a marker', () => {
  for (const source of ['error-logic', 'error-logic-sandbox', 'error_logic_simulation']) {
    const unmarked = { source, metadata: {} };
    assert.equal(policy.isErrorLogicRecord(unmarked), true, source);
    assert.throws(() => policy.assertSharedTaskIngressAllowed(unmarked), /complete contained-simulation deny policy/, source);
  }
});


test('does not conflate AZRAEL emulator records with Error Logic records', () => {
  for (const source of ['azrael-simulation', 'azrael_emulator']) {
    const separate = { source, metadata: {} };
    assert.equal(policy.isErrorLogicRecord(separate), false, source);
    assert.equal(policy.assertSharedTaskIngressAllowed(separate), true, source);
  }
});
