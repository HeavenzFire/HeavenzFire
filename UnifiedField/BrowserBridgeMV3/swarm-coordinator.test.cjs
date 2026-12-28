'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { verifyLedger } = require('../FieldCore/evidence-ledger.cjs');
const { ROLE_IDS, WorkerFleet } = require('./fleet.cjs');
const { SwarmCoordinator } = require('./swarm-coordinator.cjs');

function withLedger(callback) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-online-swarm-'));
  try {
    callback(path.join(directory, 'evidence.jsonl'));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function workersByRole(fleet) {
  const workers = new Map();
  for (let index = 0; index < 10000 && workers.size < ROLE_IDS.length; index++) {
    const workerId = 'swarm-test-' + index;
    const registered = fleet.registerOnline(workerId);
    workers.set(registered.roleId, workerId);
  }
  assert.equal(workers.size, ROLE_IDS.length);
  return workers;
}

test('role identities and shard maps are stable across reconnects', () => {
  const fleet = new WorkerFleet();
  const first = fleet.registerOnline('stable-worker');
  const shardMap = fleet.shards[first.shard];
  const reconnect = fleet.registerOnline('stable-worker');
  assert.equal(reconnect.reconnected, true);
  assert.equal(reconnect.shard, first.shard);
  assert.equal(reconnect.roleId, first.roleId);
  assert.equal(fleet.shards[first.shard], shardMap);
  assert.equal(shardMap.size, 1);
  assert.equal(fleet.metrics().shardCount, 64);
});

test('online registry rejects a registration beyond the configured 10k limit', () => {
  const fleet = new WorkerFleet();
  for (let index = 0; index < 10000; index++) {
    assert.equal(fleet.registerOnline('cap-worker-' + index).ok, true);
  }
  assert.deepEqual(fleet.registerOnline('cap-worker-overflow'), {
    ok: false,
    code: 'ONLINE_REGISTRY_FULL'
  });
  assert.equal(fleet.metrics().onlineRegistered, 10000);
});

test('ternary task gates abstain without evidence and deny unsafe actions', () => {
  withLedger(evidencePath => {
    const swarm = new SwarmCoordinator({ evidencePath });
    const abstained = swarm.submitWork({ id: 'unknown-work', action: 'defensive.analysis', payload: 'bounded analysis' });
    assert.equal(abstained.gate.decision, 0);
    assert.equal(abstained.accepted, false);

    const denied = swarm.submitWork({
      id: 'unsafe-work',
      action: 'credential.extraction',
      payload: 'bounded analysis',
      evidence: { status: 'verified', refs: ['test:verified'] }
    });
    assert.equal(denied.gate.decision, -1);
    assert.equal(denied.accepted, false);
    assert.equal(swarm.metrics().roleTasksPending, 0);
  });
});

test('sixteen role acknowledgements are independently cross-checked and hash-journaled', () => {
  withLedger(evidencePath => {
    const fleet = new WorkerFleet();
    const workers = workersByRole(fleet);
    const swarm = new SwarmCoordinator({ fleet, evidencePath });
    const submission = swarm.submitWork({
      id: 'verified-work',
      action: 'defensive.analysis',
      payload: 'bounded defensive task payload',
      evidence: { status: 'verified', refs: ['test:verified-input'] }
    });
    assert.equal(submission.accepted, true);

    for (const roleId of ROLE_IDS) {
      const workerId = workers.get(roleId);
      const claim = swarm.claim(workerId);
      assert.equal(claim.ok, true);
      assert.equal(claim.roleId, roleId);
      const artifactHash = crypto.createHash('sha256').update(roleId).digest('hex');
      assert.equal(swarm.acknowledge({
        workerId,
        taskId: submission.taskId,
        artifactHash,
        summary: roleId + ' completed its bounded role output'
      }).ok, true);
    }

    const targetWorkerId = workers.get('builder');
    for (const reviewerRole of ['test-engineer', 'security-reviewer', 'adversarial-verifier', 'evidence-auditor']) {
      assert.equal(swarm.crossCheck({
        taskId: submission.taskId,
        reviewerId: workers.get(reviewerRole),
        targetRoleId: 'builder',
        verdict: 'true',
        score: 90,
        summary: 'Independent role check recorded'
      }).ok, true);
    }
    assert.notEqual(targetWorkerId, workers.get('security-reviewer'));
    assert.deepEqual(swarm.grade(submission.taskId), {
      ok: true, grade: 'true', score: 90, requiredReviews: 4, reviewCount: 4
    });
    assert.equal(verifyLedger(evidencePath).count, 38);
    assert.equal(swarm.metrics().roleTasksAcknowledged, ROLE_IDS.length);
    assert.equal(swarm.metrics().crossChecks, 4);
  });
});

test('queue admission rejects overflow before creating role tasks', () => {
  withLedger(evidencePath => {
    const fleet = new WorkerFleet({ queueCap: 15 });
    const swarm = new SwarmCoordinator({ fleet, evidencePath });
    const result = swarm.submitWork({
      id: 'too-large-for-queue',
      action: 'defensive.analysis',
      payload: 'bounded task',
      evidence: { status: 'verified', refs: ['test:verified-input'] }
    });
    assert.deepEqual(result, { ok: false, code: 'ONLINE_BACKPRESSURE_FULL', cap: 15 });
    assert.equal(swarm.metrics().tasksAdmitted, 0);
  });
});
