'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  canonicalize,
  sha256,
  createCoordinationPacket,
  verifyPacketHash,
  verifyJournalFile,
  createCoordinationLedger
} = require('./coordination-packet-protocol.cjs');

function fixture(overrides = {}) {
  return {
    schema: 'heavenzfire.packet.v1',
    task_id: 'task-0001',
    packet_id: 'packet-0001',
    agent_id: 'architect-01',
    run_id: 'run-test-001',
    logical_tick: 1,
    phase: 'PROPOSE',
    intent: 'Validate service recovery behavior',
    input_hashes: ['sha256:' + 'a'.repeat(64)],
    output_hash: 'sha256:' + 'b'.repeat(64),
    dependencies: [],
    budget: { tokens: 4000, time_ms: 30000, retries: 1 },
    status: 'PROPOSED',
    attempt: 1,
    provenance: { model: 'fixture-model-v1', prompt_version: 'v1', previous_packet: null },
    ...overrides
  };
}

function advanceToChallengePassed(ledger, taskId) {
  ledger.transition(taskId, 'VERIFYING', { role: 'verifier', id: 'verify-01' });
  ledger.transition(taskId, 'VERIFIED', { role: 'verifier', id: 'verify-01' }, { reference: 'test://verification/1' });
  ledger.transition(taskId, 'CHALLENGING', { role: 'adversary', id: 'loki-01' });
  ledger.transition(taskId, 'CHALLENGE_PASSED', { role: 'adversary', id: 'loki-01' }, { reference: 'test://challenge/1' });
}

test('canonical JSON sorts object keys and preserves array order', () => {
  assert.equal(canonicalize({ z: 1, a: { y: 2, x: 3 } }), '{"a":{"x":3,"y":2},"z":1}');
  assert.notEqual(sha256({ values: [1, 2] }), sha256({ values: [2, 1] }));
});

test('canonical JSON rejects undefined and non-finite values', () => {
  assert.throws(() => canonicalize({ a: undefined }), /undefined/);
  assert.throws(() => canonicalize([Infinity]), /non-finite/);
});

test('packet creation hashes canonical content excluding packet_hash', () => {
  const packet = createCoordinationPacket(fixture());
  assert.match(packet.packet_hash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(verifyPacketHash(packet), true);
  assert.equal(Object.isFrozen(packet), true);
});

test('packet hash detects payload modification', () => {
  const packet = createCoordinationPacket(fixture());
  const changed = { ...packet, intent: 'altered after signing' };
  assert.equal(verifyPacketHash(changed), false);
});

test('invalid schema, phase, identifiers, budgets and hashes are rejected', () => {
  assert.throws(() => createCoordinationPacket(fixture({ schema: 'v0' })), /schema/);
  assert.throws(() => createCoordinationPacket(fixture({ phase: 'COMMIT' })), /PROPOSE/);
  assert.throws(() => createCoordinationPacket(fixture({ task_id: '../escape' })), /task_id/);
  assert.throws(() => createCoordinationPacket(fixture({ budget: { tokens: -1, time_ms: 1, retries: 0 } })), /budget.tokens/);
  assert.throws(() => createCoordinationPacket(fixture({ output_hash: 'not-a-hash' })), /output_hash/);
});

test('duplicate dependencies and self-dependencies are rejected', () => {
  assert.throws(() => createCoordinationPacket(fixture({ dependencies: ['task-2', 'task-2'] })), /duplicate dependency/);
  assert.throws(() => createCoordinationPacket(fixture({ dependencies: ['task-0001'] })), /depend on itself/);
});

test('only owning generator may submit packet and duplicate packet IDs are rejected', () => {
  const ledger = createCoordinationLedger({ runId: 'run-test-001' });
  const packet = createCoordinationPacket(fixture());
  assert.throws(() => ledger.recordPacket(packet, { role: 'verifier', id: 'verify-01' }), /generator/);
  ledger.recordPacket(packet, { role: 'generator', id: 'architect-01' });
  assert.throws(() => ledger.recordPacket(packet, { role: 'generator', id: 'architect-01' }), /duplicate packet_id/);
});

test('stale logical ticks, wrong run IDs and uncommitted dependencies fail closed', () => {
  const ledger = createCoordinationLedger({ runId: 'run-test-001' });
  const first = createCoordinationPacket(fixture({ logical_tick: 1 }));
  ledger.recordPacket(first, { role: 'generator', id: 'architect-01' });
  const stale = createCoordinationPacket(fixture({ task_id: 'task-2', packet_id: 'packet-2', logical_tick: 1 }));
  assert.throws(() => ledger.recordPacket(stale, { role: 'generator', id: 'architect-01' }), /stale logical_tick/);
  const wrongRun = createCoordinationPacket(fixture({ task_id: 'task-3', packet_id: 'packet-3', run_id: 'run-other', logical_tick: 10 }));
  assert.throws(() => ledger.recordPacket(wrongRun, { role: 'generator', id: 'architect-01' }), /run_id/);
  const dependent = createCoordinationPacket(fixture({ task_id: 'task-4', packet_id: 'packet-4', logical_tick: 10, dependencies: ['task-0001'] }));
  assert.throws(() => ledger.recordPacket(dependent, { role: 'generator', id: 'architect-01' }), /not committed/);
});

test('generator cannot self-certify and only verifier can attest verification', () => {
  const ledger = createCoordinationLedger({ runId: 'run-test-001' });
  ledger.recordPacket(createCoordinationPacket(fixture()), { role: 'generator', id: 'architect-01' });
  assert.throws(() => ledger.transition('task-0001', 'VERIFIED', { role: 'generator', id: 'architect-01' }, { reference: 'self-asserted' }), /cannot perform/);
  assert.throws(() => ledger.transition('task-0001', 'VERIFYING', { role: 'adversary', id: 'loki-01' }), /cannot perform/);
});

test('one actor identity cannot occupy generator and verifier trust roles', () => {
  const ledger = createCoordinationLedger({ runId: 'run-test-001' });
  ledger.recordPacket(createCoordinationPacket(fixture()), { role: 'generator', id: 'architect-01' });
  assert.throws(
    () => ledger.transition('task-0001', 'VERIFYING', { role: 'verifier', id: 'architect-01' }),
    /cannot cross trust roles/
  );
});

test('a second attempt cannot be registered before recovery is entered', () => {
  const ledger = createCoordinationLedger({ runId: 'run-test-001' });
  ledger.recordPacket(createCoordinationPacket(fixture()), { role: 'generator', id: 'architect-01' });
  const retry = createCoordinationPacket(fixture({
    packet_id: 'packet-0002',
    logical_tick: ledger.logicalTick + 1,
    attempt: 2,
    provenance: { model: 'fixture-model-v1', prompt_version: 'v1-repair', previous_packet: 'packet-0001' }
  }));
  assert.throws(
    () => ledger.recordPacket(retry, { role: 'generator', id: 'architect-01' }),
    /active or terminal attempt/
  );
});

test('recovery requires an auditable reason', () => {
  const ledger = createCoordinationLedger({ runId: 'run-test-001' });
  ledger.recordPacket(createCoordinationPacket(fixture()), { role: 'generator', id: 'architect-01' });
  assert.throws(
    () => ledger.transition('task-0001', 'RECOVERY', { role: 'recovery', id: 'recovery-01' }),
    /bounded reason/
  );
});

test('illegal transitions and missing evidence are rejected', () => {
  const ledger = createCoordinationLedger({ runId: 'run-test-001' });
  ledger.recordPacket(createCoordinationPacket(fixture()), { role: 'generator', id: 'architect-01' });
  assert.throws(() => ledger.transition('task-0001', 'COMMITTED', { role: 'coordinator', id: 'coord-01' }, { authorized: true, budgetAvailable: true, unresolvedCriticalFindings: 0, reference: 'release' }), /illegal state/);
  ledger.transition('task-0001', 'VERIFYING', { role: 'verifier', id: 'verify-01' });
  assert.throws(() => ledger.transition('task-0001', 'VERIFIED', { role: 'verifier', id: 'verify-01' }), /requires an evidence reference/);
});

test('commit requires verifier, adversarial pass, authorization, budget and zero critical findings', () => {
  const ledger = createCoordinationLedger({ runId: 'run-test-001' });
  ledger.recordPacket(createCoordinationPacket(fixture()), { role: 'generator', id: 'architect-01' });
  advanceToChallengePassed(ledger, 'task-0001');
  const actor = { role: 'coordinator', id: 'coord-01' };
  assert.throws(() => ledger.transition('task-0001', 'COMMITTED', actor, { reference: 'release', authorized: false, budgetAvailable: true, unresolvedCriticalFindings: 0 }), /authorization/);
  assert.throws(() => ledger.transition('task-0001', 'COMMITTED', actor, { reference: 'release', authorized: true, budgetAvailable: false, unresolvedCriticalFindings: 0 }), /budget/);
  assert.throws(() => ledger.transition('task-0001', 'COMMITTED', actor, { reference: 'release', authorized: true, budgetAvailable: true, unresolvedCriticalFindings: 1 }), /unresolved critical/);
  const result = ledger.transition('task-0001', 'COMMITTED', actor, { reference: 'release://approved', authorized: true, budgetAvailable: true, unresolvedCriticalFindings: 0 });
  assert.equal(result.task.status, 'COMMITTED');
  assert.equal(result.task.committed, true);
});

test('recovery requires a new packet attempt and preserves the prior packet record', () => {
  const ledger = createCoordinationLedger({ runId: 'run-test-001' });
  const first = createCoordinationPacket(fixture());
  ledger.recordPacket(first, { role: 'generator', id: 'architect-01' });
  ledger.transition('task-0001', 'VERIFYING', { role: 'verifier', id: 'verify-01' });
  ledger.transition('task-0001', 'REJECTED', { role: 'verifier', id: 'verify-01' }, { reference: 'test://rejection/1' });
  ledger.transition('task-0001', 'RECOVERY', { role: 'recovery', id: 'recovery-01' }, { reason: 'repair required' });
  assert.throws(() => ledger.transition('task-0001', 'PROPOSED', { role: 'generator', id: 'architect-01' }, { packet_id: 'packet-0001' }), /next valid packet attempt/);
  const retry = createCoordinationPacket(fixture({
    packet_id: 'packet-0002',
    logical_tick: ledger.logicalTick + 1,
    attempt: 2,
    provenance: { model: 'fixture-model-v1', prompt_version: 'v1-repair', previous_packet: 'packet-0001' }
  }));
  ledger.recordPacket(retry, { role: 'generator', id: 'architect-01' });
  const result = ledger.transition('task-0001', 'PROPOSED', { role: 'generator', id: 'architect-01' }, { packet_id: 'packet-0002' });
  assert.equal(result.task.attempt, 2);
  assert.equal(result.task.packetId, 'packet-0002');
  assert.equal(result.task.status, 'PROPOSED');
});

test('ledger events are sequence ordered, hash chained and tamper evident', () => {
  let instant = 0;
  const ledger = createCoordinationLedger({ runId: 'run-test-001', now: () => new Date(instant++ * 1000).toISOString() });
  ledger.recordPacket(createCoordinationPacket(fixture()), { role: 'generator', id: 'architect-01' });
  ledger.transition('task-0001', 'VERIFYING', { role: 'verifier', id: 'verify-01' });
  assert.equal(ledger.verifyLedger().valid, true);
  const events = ledger.getEvents();
  assert.equal(events[0].sequence < events[1].sequence, true);
  assert.match(events[0].event_hash, /^sha256:/);
  assert.throws(() => { events[0].details.packet_id = 'tampered'; }, TypeError);
  assert.equal(ledger.verifyLedger().valid, true);
});

test('durable journal survives restart and reconstructs task state', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-ledger-'));
  const journalPath = path.join(directory, 'run.jsonl');
  try {
    const ledger = createCoordinationLedger({
      runId: 'run-test-001',
      journalPath,
      now: () => '2026-12-13T00:00:00.000Z'
    });
    ledger.recordPacket(createCoordinationPacket(fixture()), { role: 'generator', id: 'architect-01' });
    ledger.transition('task-0001', 'VERIFYING', { role: 'verifier', id: 'verify-01' });
    const beforeClose = ledger.verifyLedger();
    assert.equal(beforeClose.valid, true);
    assert.equal(beforeClose.durable, true);
    const lastTick = ledger.logicalTick;
    ledger.close();
    assert.throws(() => ledger.transition('task-0001', 'VERIFIED', { role: 'verifier', id: 'verify-01' }, { reference: 'test://verify' }), /closed/);

    const disk = verifyJournalFile(journalPath, 'run-test-001');
    assert.equal(disk.valid, true);
    assert.equal(disk.eventCount, 2);

    const resumed = createCoordinationLedger({ runId: 'run-test-001', journalPath, resume: true });
    assert.equal(resumed.logicalTick, lastTick);
    assert.equal(resumed.getTask('task-0001').status, 'VERIFYING');
    resumed.transition('task-0001', 'VERIFIED', { role: 'verifier', id: 'verify-01' }, { reference: 'test://verify/1' });
    assert.equal(resumed.verifyLedger().valid, true);
    resumed.close();

    const resumedAgain = createCoordinationLedger({ runId: 'run-test-001', journalPath, resume: true });
    assert.equal(resumedAgain.getTask('task-0001').status, 'VERIFIED');
    resumedAgain.close();
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('durable journal fails closed on a truncated final record', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-ledger-truncated-'));
  const journalPath = path.join(directory, 'run.jsonl');
  try {
    const ledger = createCoordinationLedger({ runId: 'run-test-001', journalPath });
    ledger.recordPacket(createCoordinationPacket(fixture()), { role: 'generator', id: 'architect-01' });
    ledger.close();
    fs.appendFileSync(journalPath, '{"partial":');
    assert.equal(verifyJournalFile(journalPath, 'run-test-001').reason, 'truncated_final_record');
    assert.throws(
      () => createCoordinationLedger({ runId: 'run-test-001', journalPath, resume: true }),
      /invalid journal/
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('durable journal refuses a different run ID and a second exclusive creator', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-ledger-exclusive-'));
  const journalPath = path.join(directory, 'run.jsonl');
  try {
    const ledger = createCoordinationLedger({ runId: 'run-test-001', journalPath });
    assert.throws(() => createCoordinationLedger({ runId: 'run-test-001', journalPath }), /EEXIST/);
    assert.throws(() => createCoordinationLedger({ runId: 'run-test-001', journalPath }), /EEXIST/);
    ledger.close();
    assert.throws(() => createCoordinationLedger({ runId: 'run-other', journalPath, resume: true }), /run_id_mismatch/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('logical tick advances monotonically for every accepted event', () => {
  const ledger = createCoordinationLedger({ runId: 'run-test-001', initialTick: 10 });
  ledger.recordPacket(createCoordinationPacket(fixture({ logical_tick: 11 })), { role: 'generator', id: 'architect-01' });
  ledger.transition('task-0001', 'VERIFYING', { role: 'verifier', id: 'verify-01' });
  assert.equal(ledger.logicalTick, 12);
  assert.deepEqual(ledger.getEvents().map(event => event.sequence), [11, 12]);
  const skipped = createCoordinationPacket(fixture({ task_id: 'task-0002', packet_id: 'packet-0002', logical_tick: 14 }));
  assert.throws(() => ledger.recordPacket(skipped, { role: 'generator', id: 'architect-01' }), /skipped logical tick/);
});
