'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHashLedger, createUnifiedDispatch, evaluateEvidence } = require('./unified-dispatch.cjs');

function fixture(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-unified-dispatch-'));
  const ledger = createHashLedger(path.join(dir, 'events.jsonl'));
  const sha = 'a'.repeat(40);
  const task = {
    id: 'dots-1', type: 'review', status: 'queued', approved: true, leaseGeneration: 1,
    input: { orchestratorTaskId: '00000000-0000-4000-8000-000000000001', candidateCommit: sha }
  };
  let stored = { ...task };
  const calls = [];
  const dots = {
    listTasks: async () => [stored],
    claimNext: async () => { stored = { ...stored, status: 'leased' }; calls.push('claim'); return stored; },
    completeTask: async (_id, _worker, _generation, result) => { stored = { ...stored, status: 'completed', result }; calls.push('complete'); return stored; },
    failTask: async () => { stored = { ...stored, status: 'failed' }; calls.push('fail'); return stored; },
    releaseTask: async () => { calls.push('release'); }
  };
  const orchestrator = { getTask: async () => ({ id: task.input.orchestratorTaskId, state: 'approved', candidateCommit: sha }) };
  const github = { getCommit: async () => ({ repository: 'HeavenzFire/HeavenzFire', sha, exists: true }) };
  const executeLocal = async () => ({ task: { state: 'completed', verificationStatus: 'verified', consensus: { decision: 1 } } });
  return {
    dir, ledger, sha, task, calls, dots, orchestrator, github, executeLocal,
    make: extra => createUnifiedDispatch({ dots, orchestrator, github, executeLocal, ledger, ...extra }),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true })
  };
}

test('ternary gate binds Dots approval, independent Orchestrator approval and GitHub commit', () => {
  const f = fixture();
  try {
    assert.equal(evaluateEvidence(f.task, { state: 'approved', candidateCommit: f.sha },
      { repository: 'HeavenzFire/HeavenzFire', sha: f.sha, exists: true }).decision, 1);
    assert.equal(evaluateEvidence(f.task, { state: 'proposed', candidateCommit: f.sha },
      { repository: 'HeavenzFire/HeavenzFire', sha: f.sha, exists: true }).decision, 0);
    assert.equal(evaluateEvidence(f.task, { state: 'approved', candidateCommit: 'b'.repeat(40) },
      { repository: 'HeavenzFire/HeavenzFire', sha: f.sha, exists: true }).decision, -1);
  } finally { f.cleanup(); }
});

test('dispatch records queued->leased->running->succeeded only after independent ACCEPT', async () => {
  const f = fixture();
  try {
    const result = await f.make().dispatchOne();
    assert.equal(result.state, 'succeeded');
    assert.deepEqual(f.calls, ['claim', 'complete']);
    assert.deepEqual(f.ledger.read().map(x => x.state), ['queued', 'leased', 'running', 'succeeded']);
    assert.match(result.ledgerHash, /^[a-f0-9]{64}$/);
  } finally { f.cleanup(); }
});

test('missing independent approval abstains without leasing or executing', async () => {
  const f = fixture();
  try {
    f.orchestrator.getTask = async () => ({ id: f.task.input.orchestratorTaskId, state: 'proposed', candidateCommit: f.sha });
    const result = await f.make().dispatchOne();
    assert.equal(result.state, 'abstained');
    assert.deepEqual(f.calls, []);
    assert.equal(f.ledger.read()[0].state, 'abstained');
  } finally { f.cleanup(); }
});

test('completed execution without UF-TCP ACCEPT is recorded as abstained', async () => {
  const f = fixture();
  try {
    const dispatch = f.make({ executeLocal: async () => ({ task: { state: 'completed', verificationStatus: 'pending', consensus: { decision: 0 } } }) });
    const result = await dispatch.dispatchOne();
    assert.equal(result.state, 'abstained');
    assert.deepEqual(f.calls, ['claim', 'complete']);
    assert.equal(f.ledger.read().at(-1).gateDecision, 0);
  } finally { f.cleanup(); }
});

test('local execution failure is terminal and recorded', async () => {
  const f = fixture();
  try {
    const result = await f.make({ executeLocal: async () => { throw new Error('local_execution_failed'); } }).dispatchOne();
    assert.equal(result.state, 'failed');
    assert.deepEqual(f.calls, ['claim', 'fail']);
    assert.equal(f.ledger.read().at(-1).state, 'failed');
  } finally { f.cleanup(); }
});

test('hash ledger rejects tampering', () => {
  const f = fixture();
  try {
    f.ledger.append({ taskId: 'x', state: 'queued' });
    const raw = fs.readFileSync(f.ledger.filePath, 'utf8').replace('"state":"queued"', '"state":"running"');
    fs.writeFileSync(f.ledger.filePath, raw);
    assert.throws(() => f.ledger.read(), /ledger_hash_chain_invalid/);
  } finally { f.cleanup(); }
});
