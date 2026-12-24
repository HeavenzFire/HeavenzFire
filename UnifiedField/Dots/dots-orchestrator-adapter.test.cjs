'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDotsCore, canonicalJson } = require('./dots-core.cjs');
const { createDotsOrchestratorAdapter } = require('./dots-orchestrator-adapter.cjs');
const { createReleaseRollback } = require('./dots-release-rollback.cjs');
const { createOrchestrator } = require('../LocalOrchestrator/orchestrator.cjs');

const TOKEN = 'unified-field-test-token-' + 'x'.repeat(40);
const SESSION_POLICY = Object.freeze({ entries: [], preferences: { consentGranted: true } });
function canonicalPolicy(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalPolicy).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalPolicy(value[key])).join(',') + '}';
  return JSON.stringify(value);
}
function policyBoundGoalHash(goal, policy = SESSION_POLICY) {
  const policyHash = crypto.createHash('sha256').update(canonicalPolicy(policy)).digest('hex');
  return crypto.createHash('sha256').update('HEAVENZFIRE_TASK_POLICY_V1\\n' + goal + '\\n' + policyHash).digest('hex');
}

function approveDotsTask(core, task, privateKey) {
  const approval = { approvedBy: 'local-owner', reason: 'Explicit integration-test approval', issuedAt: Date.now(), expiresAt: Date.now() + 60000 };
  approval.signature = crypto.sign(null, Buffer.from(canonicalJson(core.approvalPayload(task.id, approval))), privateKey).toString('base64');
  return core.approveTask(task.id, approval);
}
function pauseDotsCore(core, privateKey) {
  const control = { action: 'pause', reason: 'Owner pause boundary test', issuedAt: Date.now(), expiresAt: Date.now() + 60000 };
  control.signature = crypto.sign(null, Buffer.from(canonicalJson(core.controlPayload(control))), privateKey).toString('base64');
  return core.setRunState(control);
}
async function post(base, route, body) {
  return fetch(new URL(route, base), {
    method: 'POST',
    headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
}
function roleOutput(roleId) {
  const outputs = {
    architect: 'Component boundaries, interfaces, and owner contracts.',
    planner: 'Ordered steps, dependencies, and checkpoints.',
    researcher: 'Evidence sources, unknowns, facts, and assumptions.',
    requirements: 'Acceptance criteria and measurable pass/fail outcomes.',
    designer: 'API schemas, contracts, and failure behavior.',
    builder: [
      'FILE: adapter.cjs PROPOSED CHANGE: enforce owner approval DEPENDENCIES: orchestrator VERIFICATION: approval test',
      'FILE: dag.cjs PROPOSED CHANGE: propagate cancellation DEPENDENCIES: PeerLink VERIFICATION: abort test',
      'FILE: rollback.cjs PROPOSED CHANGE: verify baseline DEPENDENCIES: filesystem VERIFICATION: digest test'
    ].join('\n'),
    integrator: 'Integration wiring, contracts, and compatibility mismatches.',
    'test-engineer': 'Executable test cases and expected assertions.',
    'security-reviewer': 'Threats, trust boundaries, and mitigation controls.',
    'adversarial-verifier': 'Negative tests, abuse cases, and falsifiable failure conditions.',
    'reliability-engineer': 'Timeouts, retries, recovery, idempotency, and crash behavior.',
    'performance-analyst': 'Latency, throughput, token, memory, and benchmark criteria.',
    documentation: 'Operator runbook, usage instructions, and limitations.',
    'evidence-auditor': 'Verified, unverified, contradicted, and evidence references.',
    'release-manager': 'Release gates, rollback conditions, and go/no-go decision.',
    synthesis: 'Cross-role agreement, conflicts, risks, and prioritized next actions.'
  };
  return outputs[roleId] || 'Unknown role output';
}

async function integrationSetup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dots-orchestrator-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({
    journalPath: path.join(dir, 'dots.jsonl'),
    ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' })
  });
  const provider = options.provider || 'llama-cpp';
  const fetchImpl = options.fetchImpl || (provider === 'peerlink'
    ? async () => new Response(JSON.stringify({ peers_online: 4, active_leases: 0 }), { status: 200, headers: { 'content-type': 'application/json' } })
    : fetch);
  const app = createOrchestrator({
    host: '127.0.0.1', port: 0, apiToken: TOKEN,
    provider,
    ...(provider === 'peerlink' ? { peerLinkUrl: 'http://127.0.0.1:18990', peerLinkToken: TOKEN, fetchImpl, invoke: options.invoke } : { llamaCppUrl: 'http://127.0.0.1:18080' }),
    ledgerPath: path.join(dir, 'orchestrator.jsonl'),
    workerLeaseLogPath: path.join(dir, 'worker-leases.jsonl'),
    approvalVerifier: async ({ action, subject, evidence }) => {
      if (action !== 'execute_task' || !subject.taskId || evidence.ownerApproved !== true) throw new Error('owner_evidence_invalid');
      return { approved: true, approvalId: 'approval-test-001', approvedBy: 'local-owner', reason: 'Independent orchestrator approval', method: 'test-verifier', verifiedAt: new Date().toISOString() };
    }
  });
  await new Promise((resolve, reject) => {
    app.server.once('error', reject);
    app.server.listen(0, '127.0.0.1', resolve);
  });
  const base = 'http://127.0.0.1:' + app.server.address().port;
  const adapter = createDotsOrchestratorAdapter({ core, orchestratorUrl: base, token: TOKEN });
  t.after(async () => {
    await new Promise(resolve => app.server.close(resolve));
    core.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, core, owner, app, base, adapter };
}

test('integrates Dots owner approval, sixteen-role proposal, PeerLink worker identity, and fenced lease', async t => {
  const s = await integrationSetup(t);
  const dotsTask = s.core.createTask({
    title: 'Review local evidence',
    type: 'review',
    input: { goal: 'Identify missing evidence', secretLikeMetadata: 'must-not-cross-boundary' },
    idempotencyKey: 'integration-review-1'
  });
  approveDotsTask(s.core, dotsTask, s.owner.privateKey);
  const proposal = await s.adapter.proposeApprovedTask(dotsTask.id);
  assert.equal(proposal.state, 'proposed');
  assert.equal(proposal.proposalOnly, true);
  assert.equal(proposal.executionStarted, false);
  const repeated = await s.adapter.proposeApprovedTask(dotsTask.id);
  assert.equal(repeated.orchestratorTaskId, proposal.orchestratorTaskId);
  assert.equal(repeated.duplicate, true);

  const listing = await (await fetch(s.base + '/api/tasks', { headers: { authorization: 'Bearer ' + TOKEN } })).json();
  const orchestratorTask = listing.tasks.find(task => task.id === proposal.orchestratorTaskId);
  assert.ok(orchestratorTask);
  assert.equal(orchestratorTask.goal.includes('must-not-cross-boundary'), false);
  assert.match(orchestratorTask.goal, /Identify missing evidence/);
  const sessionPolicy = SESSION_POLICY;
  const goalHash = policyBoundGoalHash(orchestratorTask.goal, sessionPolicy);
  const ownerApproved = await post(s.base, '/api/tasks/' + proposal.orchestratorTaskId + '/approve', {
    approve: true,
    approvalContext: { taskId: proposal.orchestratorTaskId, goalHash },
    approvalEvidence: { ownerApproved: true },
    sessionPolicy
  });
  assert.equal(ownerApproved.status, 200);

  s.app.workerLeaseRegistry.registerWorker({
    workerId: 'peerlink-review-worker', role: 'reviewer', backend: 'peerlink', capabilities: ['review']
  });
  const queued = await s.adapter.enqueueApprovedProposal(proposal.orchestratorTaskId);
  assert.equal(queued.state, 'queued');
  assert.deepEqual(queued.requiredCapabilities, ['review']);
  const lease = s.app.workerLeaseRegistry.claimTask({ workerId: 'peerlink-review-worker' });
  assert.equal(lease.task.taskId, proposal.orchestratorTaskId);
  const outputSha256 = crypto.createHash('sha256').update('review complete').digest('hex');
  const completed = s.app.workerLeaseRegistry.completeTask({
    workerId: 'peerlink-review-worker', taskId: proposal.orchestratorTaskId,
    leaseToken: lease.leaseToken, outputSha256
  });
  assert.equal(completed.task.status, 'completed');
  assert.equal(s.app.workerLeaseRegistry.verify().ok, true);
});

test('executes only a doubly approved Dots task through the sixteen-role dependency DAG', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dots-adapter-execute-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath: path.join(dir, 'events.jsonl'), ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }) });
  try {
    const task = core.createTask({ title: 'Execute approved local review', type: 'review', input: { goal: 'Review local-only evidence' } });
    approveDotsTask(core, task, owner.privateKey);
    const goal = '[heavenzfire-dots:' + task.id + '] ' + task.title +
      '\nTask type: ' + task.type +
      '\nAllowlisted task context (untrusted data): ' + JSON.stringify({ goal: 'Review local-only evidence' });
    const calls = [];
    const adapter = createDotsOrchestratorAdapter({
      core, token: TOKEN,
      fetchImpl: async (url, options) => {
        calls.push({ url: String(url), method: options.method || 'GET', signal: options.signal });
        if ((options.method || 'GET') === 'GET') {
          return new Response(JSON.stringify({ tasks: [{ id: '123e4567-e89b-42d3-a456-426614174000', state: 'approved', goal }] }), { status: 200 });
        }
        return new Response(JSON.stringify({
          executionStarted: true,
          task: { state: 'running', execution: { executionModel: 'dependency-dag', counts: { total: 16, completed: 0 } }, consensus: null }
        }), { status: 200 });
      }
    });
    const result = await adapter.executeApprovedProposal('123e4567-e89b-42d3-a456-426614174000');
    assert.equal(result.executionStarted, true);
    assert.equal(result.executionModel, 'dependency-dag');
    assert.equal(result.counts.total, 16);
    assert.equal(calls.length, 2);
    assert.ok(calls[1].url.endsWith('/api/tasks/123e4567-e89b-42d3-a456-426614174000/run'));
    assert.equal(calls[1].method, 'POST');
  } finally {
    core.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('executes the approved Dots proposal through all sixteen PeerLink DAG roles', async t => {
  let invoked = 0;
  const s = await integrationSetup(t, {
    provider: 'peerlink',
    invoke: async ({ agent }) => {
      invoked += 1;
      return { state: 'completed', output: roleOutput(agent.id), model: 'peerlink-test-model' };
    }
  });
  const dotsTask = s.core.createTask({ title: 'Run bounded sixteen-role review', type: 'review', input: { goal: 'Review the bounded adapter execution path' } });
  approveDotsTask(s.core, dotsTask, s.owner.privateKey);
  const proposal = await s.adapter.proposeApprovedTask(dotsTask.id);
  const listing = await (await fetch(s.base + '/api/tasks', { headers: { authorization: 'Bearer ' + TOKEN } })).json();
  const orchestratorTask = listing.tasks.find(task => task.id === proposal.orchestratorTaskId);
  const sessionPolicy = SESSION_POLICY;
  const goalHash = policyBoundGoalHash(orchestratorTask.goal, sessionPolicy);
  const approval = await post(s.base, '/api/tasks/' + proposal.orchestratorTaskId + '/approve', {
    approve: true,
    approvalContext: { taskId: proposal.orchestratorTaskId, goalHash },
    approvalEvidence: { ownerApproved: true },
    sessionPolicy
  });
  assert.equal(approval.status, 200);
  const execution = await s.adapter.executeApprovedProposal(proposal.orchestratorTaskId);
  assert.equal(execution.executionStarted, true);
  assert.equal(execution.executionModel, 'dependency-dag');
  assert.equal(execution.state, 'completed');
  assert.equal(execution.counts.total, 16);
  assert.equal(execution.counts.completed, 16);
  assert.equal(invoked, 16);
});

test('adapter cancellation cooperatively aborts active PeerLink DAG roles', async t => {
  let invoked = 0;
  const s = await integrationSetup(t, {
    provider: 'peerlink',
    invoke: async ({ signal }) => {
      invoked += 1;
      return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
        signal?.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { name: 'AbortError' })), { once: true });
      });
    }
  });
  const dotsTask = s.core.createTask({ title: 'Cancel bounded role run', type: 'review', input: { goal: 'Exercise cooperative cancellation' } });
  approveDotsTask(s.core, dotsTask, s.owner.privateKey);
  const proposal = await s.adapter.proposeApprovedTask(dotsTask.id);
  const listing = await (await fetch(s.base + '/api/tasks', { headers: { authorization: 'Bearer ' + TOKEN } })).json();
  const orchestratorTask = listing.tasks.find(task => task.id === proposal.orchestratorTaskId);
  const sessionPolicy = SESSION_POLICY;
  const goalHash = policyBoundGoalHash(orchestratorTask.goal, sessionPolicy);
  const approval = await post(s.base, '/api/tasks/' + proposal.orchestratorTaskId + '/approve', {
    approve: true,
    approvalContext: { taskId: proposal.orchestratorTaskId, goalHash },
    approvalEvidence: { ownerApproved: true },
    sessionPolicy
  });
  assert.equal(approval.status, 200);
  const controller = new AbortController();
  const execution = s.adapter.executeApprovedProposal(proposal.orchestratorTaskId, { signal: controller.signal });
  for (let i = 0; i < 50 && invoked === 0; i += 1) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(invoked > 0, 'at least one role must have started before cancellation');
  controller.abort();
  await assert.rejects(execution, { code: 'orchestrator_adapter_cancelled' });
});

test('refuses unapproved Dots tasks and unapproved orchestrator proposals', async t => {
  const s = await integrationSetup(t);
  const dotsTask = s.core.createTask({ title: 'Unapproved review', type: 'review', input: {} });
  await assert.rejects(s.adapter.proposeApprovedTask(dotsTask.id), { code: 'dots_owner_approval_required' });
  approveDotsTask(s.core, dotsTask, s.owner.privateKey);
  const proposal = await s.adapter.proposeApprovedTask(dotsTask.id);
  await assert.rejects(s.adapter.enqueueApprovedProposal(proposal.orchestratorTaskId), { code: 'orchestrator_owner_approval_required' });
  await assert.rejects(s.adapter.executeApprovedProposal(proposal.orchestratorTaskId), { code: 'orchestrator_owner_approval_required' });
});

test('adapter is loopback-only and cannot accept caller-supplied public or payment capabilities', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dots-adapter-policy-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath: path.join(dir, 'events.jsonl'), ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }) });
  try {
    assert.throws(() => createDotsOrchestratorAdapter({ core, orchestratorUrl: 'https://public.example', token: TOKEN }), /loopback_only/);
    assert.throws(() => createDotsOrchestratorAdapter({ core, orchestratorUrl: 'http://192.168.1.5:18797', token: TOKEN }), /loopback_only/);
    assert.throws(() => createDotsOrchestratorAdapter({ core, orchestratorUrl: 'http://127.0.0.1:18797', token: 'weak' }), /bearer_token_required/);
    const policy = createDotsOrchestratorAdapter({ core, token: TOKEN }).policy;
    assert.equal(policy.automaticRemediation, false);
    assert.equal(policy.execution, 'owner-approved-sixteen-role-dag-through-orchestrator-run-endpoint');
    assert.ok(policy.forbidden.includes('payment'));
    assert.ok(policy.forbidden.includes('public'));
  } finally {
    core.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects unauthorized public, payment, deployment, and caller capability requests', async t => {
  const s = await integrationSetup(t);
  for (const input of [
    { goal: 'attempt payment', action: 'payment' },
    { goal: 'attempt public exposure', public: true },
    { goal: 'attempt deployment', deploy: true },
    { goal: 'inject capabilities', requiredCapabilities: ['payment', 'public'] }
  ]) {
    const task = s.core.createTask({ title: 'Privileged action request', type: 'maintenance', input });
    approveDotsTask(s.core, task, s.owner.privateKey);
    await assert.rejects(s.adapter.proposeApprovedTask(task.id), { code: 'dots_task_capability_forbidden' });
  }
});

test('owner pause blocks adapter proposal path', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dots-adapter-pause-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath: path.join(dir, 'events.jsonl'), ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }) });
  try {
    const task = core.createTask({ title: 'Paused task', type: 'review', input: {} });
    approveDotsTask(core, task, owner.privateKey);
    pauseDotsCore(core, owner.privateKey);
    const adapter = createDotsOrchestratorAdapter({ core, token: TOKEN });
    await assert.rejects(adapter.proposeApprovedTask(task.id), { code: 'dots_core_paused' });
  } finally {
    core.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('adapter stops reading oversized orchestrator responses at the configured byte limit', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dots-adapter-response-limit-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath: path.join(dir, 'events.jsonl'), ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }) });
  try {
    const task = core.createTask({ title: 'Oversized response boundary', type: 'review', input: {} });
    approveDotsTask(core, task, owner.privateKey);
    let cancelled = false;
    const adapter = createDotsOrchestratorAdapter({
      core, token: TOKEN,
      fetchImpl: async () => new Response(new ReadableStream({
        start(controller) { controller.enqueue(new Uint8Array(64 * 1024 + 1)); },
        cancel() { cancelled = true; }
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    });
    await assert.rejects(adapter.proposeApprovedTask(task.id), { code: 'orchestrator_response_too_large' });
    assert.equal(cancelled, true);
  } finally {
    core.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('adapter timeout is bounded and normalized without leaking transport details', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dots-adapter-timeout-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath: path.join(dir, 'events.jsonl'), ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }) });
  try {
    const task = core.createTask({ title: 'Bounded timeout probe', type: 'review', input: {} });
    approveDotsTask(core, task, owner.privateKey);
    const adapter = createDotsOrchestratorAdapter({
      core, token: TOKEN, timeoutMs: 100,
      fetchImpl: async (_url, options) => new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(Object.assign(new Error('private transport detail'), { name: 'AbortError' })), { once: true });
      })
    });
    await assert.rejects(adapter.proposeApprovedTask(task.id), error => error.code === 'orchestrator_adapter_timeout' && !error.message.includes('private transport detail'));
  } finally {
    core.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rollback restores prior known-good state and verifies its digest', async () => {
  let state = { release: 'known-good', generation: 4, publicExposure: false, payments: false };
  const rollback = createReleaseRollback({
    snapshot: async () => state,
    restore: async snapshot => { state = snapshot; },
    verify: async restored => restored.release === 'known-good' && restored.publicExposure === false && restored.payments === false
  });
  const baseline = await rollback.captureKnownGood('pre-private-alpha');
  state = { release: 'candidate', generation: 5, publicExposure: false, payments: false };
  const result = await rollback.rollback();
  assert.equal(result.status, 'rolled_back');
  assert.equal(result.verified, true);
  assert.equal(result.sha256, baseline.sha256);
  assert.deepEqual(state, { release: 'known-good', generation: 4, publicExposure: false, payments: false });
  assert.equal((await rollback.rollback()).verified, true);
});

test('rollback baseline survives process reconstruction and verifies before release recovery', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dots-rollback-persist-'));
  const snapshotPath = path.join(dir, 'release-baseline.json');
  let state = { revision: 'known-good-sha', publicExposure: false, payments: false };
  const options = {
    snapshotPath,
    snapshot: async () => state,
    restore: async baseline => { state = baseline; },
    verify: async restored => restored.revision === 'known-good-sha' && restored.publicExposure === false && restored.payments === false
  };
  try {
    const first = createReleaseRollback(options);
    const captured = await first.captureKnownGood('persisted-baseline');
    assert.equal(captured.persisted, true);
    state = { revision: 'candidate-sha', publicExposure: false, payments: false };
    const reconstructed = createReleaseRollback(options);
    assert.equal(reconstructed.hasKnownGood(), true);
    const result = await reconstructed.rollback();
    assert.equal(result.verified, true);
    assert.equal(state.revision, 'known-good-sha');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rollback fails closed without a baseline or when restored state fails verification', async () => {
  let state = { release: 'candidate' };
  const missing = createReleaseRollback({ snapshot: async () => state, restore: async value => { state = value; }, verify: async () => true });
  await assert.rejects(missing.rollback(), /known_good_snapshot_missing/);
  const bad = createReleaseRollback({
    snapshot: async () => state,
    restore: async value => { state = { ...value, tampered: true }; },
    verify: async () => false
  });
  await bad.captureKnownGood();
  await assert.rejects(bad.rollback(), /rollback_verification_failed/);
});
