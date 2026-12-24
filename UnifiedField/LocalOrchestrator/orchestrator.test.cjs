'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createOrchestrator, readManifest, runBounded, invokeLocalRuntime, invokeGatewayRuntime, invokeLlamaCppRuntime } = require('./orchestrator.cjs');
const { createTaskLedger } = require('./task-ledger.cjs');
const { buildApprovalGoal, ARTIFACT_ROOT } = require('../SpiritAngelus/agentic-executor.cjs');
const { invokePeerLinkRuntime } = require('../PeerLink/peerlink-client.cjs');
const { createPeerLinkHub } = require('../PeerLink/peerlink-hub.cjs');
const { createPeerLinkAgent } = require('../PeerLink/peerlink-agent.cjs');
const crypto = require('node:crypto');
const ROLE_SIGNAL_FIXTURE = 'boundary interface component prerequisite completion step supplied unknown evidence requirement pass fail producer consumer state propose change file contract test expected negative threat mitigation counterexample failure recovery detection metric baseline measurement precondition rollback procedure independent proof status required evidence gate blocked hold risk action';

function roleOutputFor(roleId) {
  if (roleId === 'architect') return [
    'COMPONENTS: orchestrator; inference runtime',
    'BOUNDARIES: orchestrator owns approval and dispatch; inference runtime owns model execution',
    'INTERFACES: orchestrator sends role prompts to inference runtime and stores returned checkpoints',
    'UNKNOWNS: runtime health and semantic correctness require independent evidence'
  ].join('\n');
  if (roleId === 'planner') return [
    'STEP-1 | PREREQUISITE: approved task proposal | ACTION: validate the sixteen-role manifest and dependency graph | OWNER: orchestrator | COMPLETION: all sixteen role IDs and prerequisites pass validation',
    'STEP-2 | PREREQUISITE: validated role graph | ACTION: dispatch each role only after its prerequisites complete | OWNER: dispatcher | COMPLETION: every role has a terminal checkpoint',
    'STEP-3 | PREREQUISITE: terminal role checkpoints | ACTION: reconcile results and preserve verification gaps | OWNER: synthesis | COMPLETION: task record contains results and an explicit evidence status'
  ].join('\n');
  if (roleId === 'designer') return [
    'PRODUCER: orchestrator',
    'CONSUMER: inference runtime',
    'STATE: approved task transitions to running after trusted approval',
    'FAILURE: a closed dependency link prevents role dispatch before inference'
  ].join('\n');
  if (roleId === 'security-reviewer') return [
    'ASSET: orchestrator task API | TRUST BOUNDARY: loopback listener and trusted approval verifier | THREAT: unauthorized task execution | IMPACT: unapproved local work may execute | MITIGATION: require task-bound approval evidence | NEGATIVE TEST: submit approval without verifier evidence | STATUS: SOURCE_ASSERTED',
    'ASSET: shared registry | TRUST BOUNDARY: local file lock and owner lease | THREAT: concurrent task claim | IMPACT: duplicate work or conflicting results | MITIGATION: exclusive lock and idempotency key | NEGATIVE TEST: two workers claim one task | STATUS: SOURCE_ASSERTED',
    'ASSET: nodlink controls | TRUST BOUNDARY: authenticated topology API | THREAT: unauthorized valve mutation | IMPACT: dispatch path changes | MITIGATION: bearer auth and endpoint validation | NEGATIVE TEST: invalid valve endpoint | STATUS: SOURCE_ASSERTED'
  ].join('\n');
  if (roleId === 'adversarial-verifier') return [
    'CLAIM: the orchestrator dispatches approved tasks only through available dependency links',
    'COUNTEREXAMPLE: close every braid strand on one required dependency and attempt dispatch',
    'NEGATIVE TEST: submit a valid approved task while the dependency route is blocked',
    'EXPECTED REJECTION: the run endpoint returns topology_dependencies_blocked before a shared lease is claimed',
    'FAILURE CONDITION: any role is dispatched despite the blocked dependency; retain the task ledger and response as evidence'
  ].join('\n');
  if (roleId === 'evidence-auditor') return [
    'CLAIM: a successful role run records all role outputs and a shared-registry terminal state',
    'SOURCE: orchestrator task ledger, role checkpoint journal, and shared task registry record',
    'INDEPENDENT_PROOF: independently replay the tests and verify the recorded SHA-256 artifacts',
    'STATUS: ASSERTED',
    'REQUIRED_EVIDENCE: retain the test report, artifact fingerprints, and an independent review'
  ].join('\n');
  if (roleId === 'researcher') return [
    'SUPPLIED FACTS: The test fixture marks orchestrator and inference runtime as VERIFIED; the task request supplies no source revision or quantum experiment artifact.',
    'INFERENCES: A complete role run may permit later verification, but role completion alone does not establish candidate correctness.',
    'UNKNOWNS: The candidate revision, independent reviewer identity, and actual verification evidence are not supplied.',
    'EVIDENCE REQUIRED: Retain the task ledger, regression test report, and independent verification log as evidence artifacts.'
  ].join('\n');
  if (roleId === 'test-engineer') return [
    'TEST ID: TST-UFTCP-01',
    'PRECONDITIONS: The task is approved and the candidate revision is immutable before execution.',
    'ACTION: Submit the role run and request verification with an exact candidate revision binding.',
    'EXPECTED RESULT: Role checkpoints persist and verification remains ABSTAIN until independent evidence is supplied.',
    'NEGATIVE CASE: Change the reviewed revision and confirm verification abstains on revision mismatch.',
    'EVIDENCE ARTIFACT: Retain a JSON test report and task ledger log with the response assertions.',
    'EXECUTION STATUS: PROPOSED'
  ].join('\n');
  if (roleId === 'integrator') return [
    'PRODUCER: builder role',
    'CONSUMER: integrator role',
    'CONTRACT: builder supplies three proposed file changes with dependencies and verification checks',
    'MISMATCH: no mismatch is established by supplied evidence; compatibility remains unverified',
    'ORDERING: integrator runs only after builder completes',
    'INTEGRATION CHECK: assert builder paths are allowlisted and builder status is completed before integrator dispatch'
  ].join('\n');
  if (roleId === 'requirements') return [
    'REQ-1 | REQUIREMENT: every role must return its specific deliverable | PASS: all required fields are present | FAIL: any required field is missing',
    'REQ-2 | REQUIREMENT: dependent roles run only after prerequisites complete | PASS: every prerequisite is completed | FAIL: any prerequisite is incomplete',
    'REQ-3 | REQUIREMENT: runtime claims require retained independent evidence | PASS: each claim links to an artifact | FAIL: any claim lacks evidence'
  ].join('\n');
  if (roleId === 'builder') return [
    'FILE: sixteen-role-orchestrator.cjs | PROPOSED CHANGE: propose a change to the role contract | DEPENDENCIES: supplied schema | VERIFICATION: run node --test',
    'FILE: sixteen-role-orchestrator.test.cjs | PROPOSED CHANGE: propose a change to the regression fixture | DEPENDENCIES: test contract | VERIFICATION: run node --test',
    'FILE: sixteen-role-orchestrator.cjs | PROPOSED CHANGE: propose a change to response validation | DEPENDENCIES: role schema | VERIFICATION: reject malformed output'
  ].join('\n');
  if (roleId === 'reliability-engineer') return [
    'FAILURE MODE: concurrent writers can race while updating the latest report.',
    'TRIGGER: a second writer attempts lock acquisition while the lock exists.',
    'DETECTION: fs.openSync(lockPath, "wx") fails with EEXIST.',
    'CONTAINMENT: reject the second writer before report mutation.',
    'RECOVERY: wait for the lock owner to exit; remove a stale lock only after confirming no owner process is active.',
    'IDEMPOTENCY: the exclusive lock serializes writers; fs.openSync itself is not idempotent.',
    'PERSISTENCE CHECK: inspect runId and counts in retained run reports and the latest report after atomic rename.'
  ].join('\n');
  if (roleId === 'performance-analyst') return [
    'METRICS: latency, accepted-output rate, and free physical memory.',
    'MEASUREMENT: record durationMs, finishReason, status, and free RAM before and after three repeated single-role runs.',
    'BASELINE: UNKNOWN; no controlled comparable baseline exists.',
    'BOTTLENECK HYPOTHESIS: limited free memory may increase model-load and inference latency; this is a hypothesis.',
    'SAFE EXPERIMENT: compare the same prompt on Qwen 2.5 3B and an existing local model at concurrency one.'
  ].join('\n');
  if (roleId === 'documentation') return [
    'PRECONDITIONS: QuantumLab workspace; confirm no repair process or lock is active.',
    'PROCEDURE: node --check .\\fast-repair-cycle.cjs; node --test .\\sixteen-role-orchestrator.test.cjs.',
    'EXPECTED OUTPUT: regression tests pass with exit code 0.',
    'RECOVERY: inspect the lock owner and wait before retrying.',
    'ROLLBACK: restore a verified backup or revert the scoped patch.',
    'LIMITATIONS: HOLD until independent integration evidence and semantic review are complete.'
  ].join('\n');
  if (roleId === 'release-manager') return [
    'GATE: security review, all role contracts, regression tests, and independent evidence are required.',
    'STATUS: HOLD; qualityGatePassed=false because semantic review and independent runtime integration evidence are unverified.',
    'BLOCKED: synthesis remains pending; independent integration evidence and semantic review are not supplied.',
    'HOLD: HOLD; no deployment; release approval remains pending independent evidence and semantic review.'
  ].join('\n');
  if (roleId === 'synthesis') return [
    'DECISION: HOLD; release-manager HOLD remains due missing independent integration evidence and semantic review.',
    'ACTIONS: audit all role outputs, retain regression tests and their evidence, and obtain independent end-to-end integration evidence.',
    'RISKS: limited memory, model hallucinations, and cross-service integration are not independently verified.',
    'EVIDENCE GAPS: no independent end-to-end runtime artifact or independent semantic sign-off exists.'
  ].join('\n');
  return ROLE_SIGNAL_FIXTURE;
}


const TEST_APPROVAL_EVIDENCE = Object.freeze({ fixture: 'trusted-human-approval-test' });
const TEST_SESSION_POLICY = Object.freeze({ entries: [], preferences: { consentGranted: true } });
function testPolicyHash(policy) {
  const canonical = value => Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']' :
    value && typeof value === 'object' ? '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}' :
    JSON.stringify(value);
  return crypto.createHash('sha256').update(canonical(policy)).digest('hex');
}
function testPolicyBoundGoalHash(goal, policyHash) {
  return crypto.createHash('sha256').update('HEAVENZFIRE_TASK_POLICY_V1\\n' + goal + '\\n' + policyHash).digest('hex');
}
const TEST_RUNTIME_EVIDENCE = Object.freeze([
  { subject: 'orchestrator', status: 'VERIFIED', source: 'test-fixture:orchestrator', observedAt: '2026-11-05T08:00:00.000Z', value: 'available' },
  { subject: 'inference runtime', status: 'VERIFIED', source: 'test-fixture:inference-runtime', observedAt: '2026-11-05T08:00:00.000Z', value: 'loopback' }
]);
async function testApprovalVerifier({ action, subject, evidence }) {
  if (!evidence || evidence.fixture !== TEST_APPROVAL_EVIDENCE.fixture || !subject || typeof subject !== 'object') throw new Error('test_approval_evidence_invalid');
  return { approved: true, approvalId: 'test-approval-' + String(subject.taskId || action), approvedBy: 'verified-test-operator', reason: 'Deterministic test approval fixture.', method: 'injected-test-verifier', verifiedAt: '2026-11-05T08:00:00.000Z' };
}
function taskApprovalPayload(taskId, goal, sessionPolicy = TEST_SESSION_POLICY) {
  const spiritAngelusTask = goal.startsWith('SPIRIT_ANGELUS_EXECUTION_V1:');
  const policyHash = spiritAngelusTask ? null : testPolicyHash(sessionPolicy);
  const goalHash = spiritAngelusTask ? crypto.createHash('sha256').update(goal).digest('hex') : testPolicyBoundGoalHash(goal, policyHash);
  return { approve: true, approvalContext: { taskId, goalHash }, approvalEvidence: TEST_APPROVAL_EVIDENCE,
    ...(spiritAngelusTask ? {} : { sessionPolicy }) };
}

async function withServer(options, fn) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-orchestrator-test-'));
  const isolatedKeys = ['HF_ORCHESTRATOR_BEARER_TOKEN', 'HF_APPROVAL_HMAC_KEY', 'HF_ORCHESTRATOR_PROVIDER', 'HF_ORCHESTRATOR_EXECUTION_MODEL', 'HF_GATEWAY_URL', 'HF_GATEWAY_TOKEN', 'HF_GATEWAY_PROVIDER', 'HF_PEERLINK_URL', 'HF_PEERLINK_TOKEN', 'HF_OLLAMA_URL', 'HF_LLAMA_CPP_URL', 'HF_LOCAL_MODEL', 'HF_PYTHON_EXECUTABLE'];
  const previousEnv = new Map(isolatedKeys.map(key => [key, process.env[key]]));
  let app;
  try {
    for (const key of isolatedKeys) delete process.env[key];
    app = createOrchestrator({
      port: 0, ledgerPath: path.join(tempDir, 'tasks.jsonl'),
      invoke: async ({ agent }) => ({ agentId: agent.id, state: 'completed', output: roleOutputFor(agent.id) }),
      approvalVerifier: testApprovalVerifier, runtimeEvidence: TEST_RUNTIME_EVIDENCE, ...options
    });
    await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
    const address = app.server.address();
    await fn('http://127.0.0.1:' + address.port);
  } finally {
    if (app && app.server.listening) await new Promise(resolve => app.server.close(resolve));
    for (const [key, value] of previousEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}


async function createCompletedTask(base, candidateCommit) {
  const body = { goal: 'Exercise the UF-TCP task verification boundary.' };
  if (candidateCommit !== undefined) body.candidateCommit = candidateCommit;
  const created = await fetch(base + '/api/tasks', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  assert.equal(created.status, 201);
  const task = (await created.json()).task;
  const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(taskApprovalPayload(task.id, body.goal))
  });
  assert.equal(approved.status, 200);
  const ran = await fetch(base + '/api/tasks/' + task.id + '/run', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}'
  });
  assert.equal(ran.status, 200);
  return task;
}

function validConsensus(candidateCommit) {
  const digest = 'a'.repeat(64);
  return {
    candidate_commit: candidateCommit,
    reviewed_commit: candidateCommit,
    tested_commit: candidateCommit,
    proposer_id: 'local-orchestrator',
    mandatory_invariants: [{ id: 'no-secret-leak', status: 'pass' }],
    counterexamples: [],
    gates: {
      tests_pass: true,
      security_review_pass: true,
      evidence_complete: true,
      reproducible: true,
      fresh: true
    },
    evidence_sha256: digest,
    verifiers: [
      { id: 'verifier-a', identity: 'process-a', execution_id: 'exec-a', isolation_id: 'sandbox-a', independent: true, evidence_sha256: digest, decision: 1, rationale: 'Reviewed the exact candidate revision.' },
      { id: 'verifier-b', identity: 'process-b', execution_id: 'exec-b', isolation_id: 'sandbox-b', independent: true, evidence_sha256: digest, decision: 1, rationale: 'Independently reproduced the required checks.' }
    ]
  };
}

test('manifest contains 16 unique named roles and caps parallelism at four', () => {
  const manifest = readManifest();
  assert.equal(manifest.agents.length, 16);
  assert.equal(new Set(manifest.agents.map(agent => agent.id)).size, 16);
  assert.ok(manifest.maxParallel >= 1 && manifest.maxParallel <= 4);
});

test('refuses non-loopback bind addresses and remote Ollama endpoints', () => {
  assert.throws(() => createOrchestrator({ host: '0.0.0.0' }), /must_bind_loopback/);
  assert.throws(() => createOrchestrator({ ollamaUrl: 'http://192.168.1.10:11434' }), /ollama_must_use_http_loopback/);
  assert.throws(() => createOrchestrator({ ollamaUrl: 'https://example.com' }), /ollama_must_use_http_loopback/);
});

test('proposal cannot run until explicit approval and then fans out to all 16 roles', async () => {
  let calls = 0;
  await withServer({ invoke: async ({ agent }) => { calls++; return { agentId: agent.id, state: 'completed', output: roleOutputFor(agent.id) }; } }, async base => {
    const created = await fetch(base + '/api/tasks', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ goal: 'Review the local orchestrator safely.' }) });
    assert.equal(created.status, 201);
    const task = (await created.json()).task;
    assert.equal(task.state, 'proposed');
    const denied = await fetch(base + '/api/tasks/' + task.id + '/run', { method: 'POST', headers: {'content-type':'application/json'}, body: '{}' });
    assert.equal(denied.status, 409);
    assert.equal(calls, 0);
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify(taskApprovalPayload(task.id, 'Review the local orchestrator safely.')) });
    assert.equal(approved.status, 200);
    const ran = await fetch(base + '/api/tasks/' + task.id + '/run', { method: 'POST', headers: {'content-type':'application/json'}, body: '{}' });
    assert.equal(ran.status, 200, await ran.clone().text());
    const result = await ran.json();
    assert.equal(result.completedRoles, 16);
    assert.equal(result.task.results.length, 16);
    assert.equal(result.task.state, 'completed');
    assert.equal(result.task.execution.executionModel, 'dependency-dag');
    assert.equal(result.task.execution.maxParallel, 1);
    assert.equal(result.task.execution.timeoutMs, 90000);
    assert.deepEqual(result.task.execution.modelsUsed, ['gemma3:1b', 'qwen2.5:0.5b']);
    assert.deepEqual(result.task.results.find(item => item.agentId === 'builder').dependencyIds, ['planner', 'designer']);
    assert.equal(result.task.results.find(item => item.agentId === 'synthesis').dependencyIds.length, 11);
    assert.equal(result.task.approval.approvedBy, 'verified-test-operator');
    assert.ok(result.task.approval.evidenceSha256);
    assert.equal(result.task.consensus.decision, 0);
    assert.equal(result.task.consensus.code, 'VERIFICATION_NOT_RUN');
    assert.equal(calls, 16);
  });
});

test('worker fleet enqueue rechecks the policy-bound approval before queuing work', async () => {
  const token = 'worker-fleet-policy-token-abcdefghijklmnopqrstuvwxyz';
  await withServer({ apiToken: token }, async base => {
    const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + token };
    const goal = 'Policy-bound worker fleet task.';
    const created = await fetch(base + '/api/tasks', {
      method: 'POST', headers, body: JSON.stringify({ goal })
    });
    const task = (await created.json()).task;
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST', headers, body: JSON.stringify(taskApprovalPayload(task.id, goal))
    });
    assert.equal(approved.status, 200);
    const queued = await fetch(base + '/api/worker-fleet/enqueue', {
      method: 'POST', headers,
      body: JSON.stringify({ taskId: task.id, requiredCapabilities: ['analysis'] })
    });
    assert.equal(queued.status, 202, await queued.clone().text());
    const body = await queued.json();
    assert.equal(body.task.taskId, task.id);
    assert.ok(body.approvalId);
  });
});

test('role dispatch requires explicit consent and binds approval to the exact policy snapshot', async () => {
  let verifierCalls = 0;
  let inferenceCalls = 0;
  await withServer({
    approvalVerifier: async input => { verifierCalls++; return testApprovalVerifier(input); },
    invoke: async ({ agent }) => { inferenceCalls++; return { agentId: agent.id, state: 'completed', output: roleOutputFor(agent.id) }; }
  }, async base => {
    const created = await fetch(base + '/api/tasks', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Policy-gated role dispatch.' })
    });
    const task = (await created.json()).task;
    const deniedPolicy = { entries: [], preferences: { consentGranted: false } };
    const denied = await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(taskApprovalPayload(task.id, task.goal, deniedPolicy))
    });
    assert.equal(denied.status, 409);
    assert.equal((await denied.json()).error, 'session_policy_denied');
    assert.equal(verifierCalls, 0);
    assert.equal(inferenceCalls, 0);
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(taskApprovalPayload(task.id, task.goal))
    });
    assert.equal(approved.status, 200);
    assert.equal(verifierCalls, 1);
    const ran = await fetch(base + '/api/tasks/' + task.id + '/run', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
    });
    assert.equal(ran.status, 200, await ran.clone().text());
    assert.equal(inferenceCalls, 16);
    assert.equal((await ran.json()).task.state, 'completed');
  });
});

test('role dispatch reserves the full sixteen-request budget before approval', async () => {
  let verifierCalls = 0;
  await withServer({
    approvalVerifier: async input => { verifierCalls++; return testApprovalVerifier(input); }
  }, async base => {
    const created = await fetch(base + '/api/tasks', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Budget-gated role dispatch.' })
    });
    const task = (await created.json()).task;
    const insufficient = { entries: [], preferences: { consentGranted: true }, budget: { requestsUsed: 0, maxRequests: 15 } };
    const denied = await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(taskApprovalPayload(task.id, task.goal, insufficient))
    });
    assert.equal(denied.status, 409);
    assert.equal((await denied.json()).error, 'session_policy_denied');
    assert.equal(verifierCalls, 0);
    const sufficient = { entries: [], preferences: { consentGranted: true }, budget: { requestsUsed: 0, maxRequests: 16 } };
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(taskApprovalPayload(task.id, task.goal, sufficient))
    });
    assert.equal(approved.status, 200);
    assert.equal(verifierCalls, 1);
  });
});

test('self-asserted request fields cannot approve a task without a trusted verifier', async () => {
  await withServer({ approvalVerifier: null }, async base => {
    const created = await fetch(base + '/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal: 'approval must be attributable' }) });
    const task = (await created.json()).task;
    const response = await fetch(base + '/api/tasks/' + task.id + '/approve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ approve: true, approvedBy: 'operator', reason: 'self-asserted', approval: { approved: true } }) });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'trusted_approval_verifier_not_configured');
    const state = await fetch(base + '/api/tasks');
    const snapshot = await state.json();
    assert.equal(snapshot.tasks.find(item => item.id === task.id)?.state, 'proposed');
  });
});

test('bounded worker pool never exceeds declared concurrency', async () => {
  let active = 0, maximum = 0;
  const results = await runBounded(Array.from({length:16}, (_, i) => i), 4, async value => {
    active++; maximum = Math.max(maximum, active);
    await new Promise(resolve => setTimeout(resolve, 3));
    active--;
    return value;
  });
  assert.equal(results.length, 16);
  assert.equal(maximum, 4);
});

test('rejects oversized goals and invalid approval payload', async () => {
  await withServer({}, async base => {
    const oversized = await fetch(base + '/api/tasks', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({goal:'x'.repeat(5000)}) });
    assert.equal(oversized.status, 400);
    const created = await fetch(base + '/api/tasks', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({goal:'test approval validation'}) });
    const task = (await created.json()).task;
    const approval = await fetch(base + '/api/tasks/' + task.id + '/approve', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({approve:false}) });
    assert.equal(approval.status, 400);
  });
});


test('JSONL task ledger persists snapshots across instances and repairs a torn final record', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-ledger-test-'));
  const filePath = path.join(directory, 'tasks.jsonl');
  try {
    const first = createTaskLedger({ filePath });
    first.save({ id: 'task-1', state: 'proposed', goal: 'durability check' });
    const second = createTaskLedger({ filePath });
    assert.deepEqual(second.load(), [{ id: 'task-1', state: 'proposed', goal: 'durability check' }]);
    fs.appendFileSync(filePath, '{"v":1,"task":');
    assert.deepEqual(second.load(), [{ id: 'task-1', state: 'proposed', goal: 'durability check' }]);
    assert.ok(fs.readFileSync(filePath, 'utf8').endsWith('\n'));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('orchestrator reloads durable task history after a process restart', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-restart-test-'));
  const ledgerPath = path.join(directory, 'tasks.jsonl');
  const first = createOrchestrator({ port: 0, ledgerPath, invoke: async ({ agent }) => ({ agentId: agent.id, state: 'completed', output: 'ok' }) });
  await new Promise(resolve => first.server.listen(0, '127.0.0.1', resolve));
  const address = first.server.address();
  let taskId;
  try {
    const created = await fetch('http://127.0.0.1:' + address.port + '/api/tasks', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ goal: 'survive restart' }) });
    taskId = (await created.json()).task.id;
  } finally {
    await new Promise(resolve => first.server.close(resolve));
  }
  const second = createOrchestrator({ port: 0, ledgerPath, invoke: async ({ agent }) => ({ agentId: agent.id, state: 'completed', output: 'ok' }) });
  try {
    const tasks = Array.from(second.tasks.values());
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].id, taskId);
    assert.equal(tasks[0].state, 'proposed');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});


test('rejects malformed candidate commit at task creation', async () => {
  await withServer({}, async base => {
    const response = await fetch(base + '/api/tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'invalid revision', candidateCommit: 'not-a-git-sha' })
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, 'candidate_commit_must_be_a_40_character_git_sha');
  });
});

test('verification cannot run before the approved task has completed', async () => {
  await withServer({}, async base => {
    const created = await fetch(base + '/api/tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'verification lifecycle', candidateCommit: 'b'.repeat(40) })
    });
    const task = (await created.json()).task;
    const verify = await fetch(base + '/api/tasks/' + task.id + '/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(validConsensus('b'.repeat(40)))
    });
    assert.equal(verify.status, 409);
  });
});

test('role completion alone remains ABSTAIN and cannot mark a task verified', async () => {
  await withServer({}, async base => {
    const task = await createCompletedTask(base);
    const response = await fetch(base + '/api/tasks/' + task.id + '/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}'
    });
    assert.equal(response.status, 200);
    const result = (await response.json()).task;
    assert.equal(result.state, 'completed');
    assert.equal(result.verificationStatus, 'abstain');
    assert.equal(result.consensus.decision, 0);
    assert.equal(result.consensus.code, 'CANDIDATE_COMMIT_MISSING');
  });
});

test('UF-TCP ACCEPT requires exact candidate, reviewed, and tested revision binding', async () => {
  await withServer({}, async base => {
    const sha = 'c'.repeat(40);
    const task = await createCompletedTask(base, sha);
    const evidence = validConsensus(sha);
    const response = await fetch(base + '/api/tasks/' + task.id + '/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(evidence)
    });
    assert.equal(response.status, 200);
    const result = (await response.json()).task;
    assert.equal(result.state, 'verified');
    assert.equal(result.verificationStatus, 'accepted');
    assert.equal(result.consensus.decision, 1);
    assert.equal(result.consensus.policy, 'UF-TCP/0.2');
  });
});

test('revision drift abstains and leaves task unverified', async () => {
  await withServer({}, async base => {
    const sha = 'd'.repeat(40);
    const task = await createCompletedTask(base, sha);
    const evidence = validConsensus(sha);
    evidence.tested_commit = 'e'.repeat(40);
    const response = await fetch(base + '/api/tasks/' + task.id + '/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(evidence)
    });
    const result = (await response.json()).task;
    assert.equal(result.state, 'completed');
    assert.equal(result.verificationStatus, 'abstain');
    assert.equal(result.consensus.code, 'REVISION_BINDING_MISMATCH');
  });
});

test('UF-TCP REJECT records a reproduced counterexample and rejects the task', async () => {
  await withServer({}, async base => {
    const sha = 'f'.repeat(40);
    const task = await createCompletedTask(base, sha);
    const evidence = validConsensus(sha);
    evidence.counterexamples = [{ id: 'reproduced-failure', status: 'reproduced' }];
    const response = await fetch(base + '/api/tasks/' + task.id + '/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(evidence)
    });
    const result = (await response.json()).task;
    assert.equal(result.state, 'rejected');
    assert.equal(result.verificationStatus, 'rejected');
    assert.equal(result.consensus.decision, -1);
    assert.equal(result.consensus.code, 'REPRODUCIBLE_COUNTEREXAMPLE');
  });
});



test('llama.cpp provider is restricted to an unauthenticated HTTP loopback endpoint', () => {
  assert.throws(() => createOrchestrator({
    provider: 'llama-cpp',
    llamaCppUrl: 'http://192.168.1.20:18080'
  }), /llama_cpp_must_use_http_loopback/);
  assert.throws(() => createOrchestrator({
    provider: 'llama-cpp',
    llamaCppUrl: 'https://127.0.0.1:18080'
  }), /llama_cpp_must_use_http_loopback/);
  assert.doesNotThrow(() => createOrchestrator({
    provider: 'llama-cpp',
    llamaCppUrl: 'http://127.0.0.1:18080'
  }));
  assert.doesNotThrow(() => createOrchestrator({
    provider: 'llama-cpp',
    llamaCppUrl: 'http://127.0.0.1:18080',
    ollamaUrl: 'https://unused-ollama.example'
  }));
});

test('llama.cpp adapter sends OpenAI-compatible local chat requests without forwarding credentials', async () => {
  let captured;
  const result = await invokeLlamaCppRuntime({
    agent: { id: 'runtime-integrator', objective: 'Verify local runtime compatibility.' },
    goal: 'Inspect the bounded local adapter.',
    model: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
    llamaCppUrl: 'http://127.0.0.1:18080',
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options, body: JSON.parse(options.body) };
      return {
        ok: true,
        json: async () => ({
          id: 'chatcmpl-local-123',
          model: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
          choices: [{ message: { content: 'Local llama.cpp response.' } }]
        })
      };
    }
  });
  assert.equal(captured.url, 'http://127.0.0.1:18080/v1/chat/completions');
  assert.equal(captured.options.method, 'POST');
  assert.equal(captured.options.headers.authorization, undefined);
  assert.equal(captured.body.model, 'qwen2.5-0.5b-instruct-q4_k_m.gguf');
  assert.equal(captured.body.stream, false);
  assert.match(captured.body.messages[1].content, /runtime-integrator/);
  assert.match(captured.body.messages[1].content, /Inspect the bounded local adapter/);
  assert.equal(result.state, 'completed');
  assert.equal(result.provider, 'llama.cpp');
  assert.equal(result.providerRequestId, 'chatcmpl-local-123');
  assert.equal(result.output, 'Local llama.cpp response.');
});

test('llama.cpp health reports local provider and does not expose credentials', async () => {
  await withServer({
    provider: 'llama-cpp',
    llamaCppUrl: 'http://127.0.0.1:18080',
    model: 'qwen2.5-0.5b-instruct-q4_k_m.gguf'
  }, async base => {
    const response = await fetch(base + '/health');
    const health = await response.json();
    assert.equal(health.provider, 'llama.cpp');
    assert.equal(health.model, 'qwen2.5-0.5b-instruct-q4_k_m.gguf');
    assert.equal(health.execution, 'loopback-openai-compatible-llama.cpp');
  });
});


test('task scheduler dispatches all 16 roles through the local llama.cpp adapter', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-llama-scheduler-test-'));
  let calls = 0;
  const app = createOrchestrator({
    port: 0,
    ledgerPath: path.join(directory, 'tasks.jsonl'),
    approvalVerifier: testApprovalVerifier,
    provider: 'llama-cpp',
    llamaCppUrl: 'http://127.0.0.1:18080',
    model: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
    fetchImpl: async (url, options) => {
      calls += 1;
      assert.equal(String(url), 'http://127.0.0.1:18080/v1/chat/completions');
      assert.equal(options.headers.authorization, undefined);
      const request = JSON.parse(options.body);
      assert.equal(request.model, 'qwen2.5-0.5b-instruct-q4_k_m.gguf');
      return {
        ok: true,
        json: async () => ({
          id: 'llama-request-' + calls,
          model: request.model,
          choices: [{ message: { content: 'local-role-result-' + calls } }]
        })
      };
    }
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const address = app.server.address();
  const base = 'http://127.0.0.1:' + address.port;
  try {
    const goal = 'Exercise the 16-role local llama.cpp path.';
    const created = await fetch(base + '/api/tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal })
    });
    const task = (await created.json()).task;
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(taskApprovalPayload(task.id, goal))
    });
    assert.equal(approved.status, 200);
    const response = await fetch(base + '/api/tasks/' + task.id + '/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}'
    });
    assert.equal(response.status, 200);
    const result = (await response.json()).task;
    assert.equal(calls, 16);
    assert.equal(result.results.length, 16);
    assert.ok(result.results.every(item => item.provider === 'llama.cpp'));
    assert.equal(result.execution.provider, 'llama.cpp');
    assert.equal(result.execution.model, 'qwen2.5-0.5b-instruct-q4_k_m.gguf');
    assert.equal(result.execution.providerRequestIds.length, 16);
    assert.equal(result.consensus.decision, 0);
    assert.equal(result.state, 'completed');
  } finally {
    await new Promise(resolve => app.server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('gateway provider is loopback-only and requires a bearer token', () => {
  assert.throws(() => createOrchestrator({
    provider: 'heavenzfire-api',
    gatewayUrl: 'http://192.168.1.10:18796',
    gatewayToken: 'x'.repeat(32)
  }), /gateway_must_use_http_loopback/);
  assert.throws(() => createOrchestrator({
    provider: 'heavenzfire-api',
    gatewayUrl: 'http://127.0.0.1:18796',
    gatewayToken: ''
  }), /gateway_bearer_token_required/);
});

test('gateway transport accepts only explicit HTTPS Tailscale Serve endpoints', () => {
  const token = 'local-bearer-token-12345678901234567890';
  assert.doesNotThrow(() => createOrchestrator({ provider: 'heavenzfire-api', gatewayTransport: 'tailnet-https', gatewayUrl: 'https://arm64-worker.example-tailnet.ts.net', gatewayToken: token }));
  assert.throws(() => createOrchestrator({ provider: 'heavenzfire-api', gatewayTransport: 'tailnet-https', gatewayUrl: 'http://arm64-worker.example-tailnet.ts.net', gatewayToken: token }), /gateway_tailnet_transport_requires_https/);
  assert.throws(() => createOrchestrator({ provider: 'heavenzfire-api', gatewayTransport: 'tailnet-https', gatewayUrl: 'https://example.com', gatewayToken: token }), /gateway_tailnet_transport_requires_https/);
  assert.throws(() => createOrchestrator({ provider: 'heavenzfire-api', gatewayTransport: 'tailnet-https', gatewayUrl: 'https://arm64-worker.example-tailnet.ts.net:8443', gatewayToken: token }), /gateway_tailnet_transport_requires_https/);
  assert.throws(() => createOrchestrator({ provider: 'heavenzfire-api', gatewayTransport: 'loopback', gatewayUrl: 'https://arm64-worker.example-tailnet.ts.net', gatewayToken: token }), /gateway_must_use_http_loopback/);
  assert.throws(() => createOrchestrator({ provider: 'heavenzfire-api', gatewayTransport: 'public-https', gatewayUrl: 'https://example.com', gatewayToken: token }), /gateway_transport_unsupported/);
});

test('gateway transport accepts only an explicit numeric Tailscale IPv4 endpoint for Android peers', () => {
  const token = 'local-bearer-token-12345678901234567890';
  assert.doesNotThrow(() => createOrchestrator({ provider: 'heavenzfire-api', gatewayTransport: 'tailnet-ip', gatewayUrl: 'http://100.64.0.10:18796', gatewayToken: token }));
  assert.doesNotThrow(() => createOrchestrator({ provider: 'heavenzfire-api', gatewayTransport: 'tailnet-ip', gatewayUrl: 'http://100.127.255.254:18796', gatewayToken: token }));
  assert.throws(() => createOrchestrator({ provider: 'heavenzfire-api', gatewayTransport: 'tailnet-ip', gatewayUrl: 'http://100.64.0.10:18796', gatewayToken: 'short-token' }), /gateway_tailnet_token_minimum_32_characters/);
  for (const url of ['http://192.168.1.20:18796', 'http://100.128.0.1:18796', 'http://100.63.255.255:18796', 'https://100.64.0.10:18796', 'http://100.64.0.10:18797', 'http://worker.example.ts.net:18796']) {
    assert.throws(() => createOrchestrator({ provider: 'heavenzfire-api', gatewayTransport: 'tailnet-ip', gatewayUrl: url, gatewayToken: token }), /gateway_tailnet_ip_requires_http_tailscale_ipv4/);
  }
});

test('gateway adapter sends authenticated provider/model provenance and captures request ID', async () => {
  let captured;
  const result = await invokeGatewayRuntime({
    agent: { id: 'adversarial-reviewer', objective: 'Try to falsify the claim.' },
    goal: 'Review commit abcdef.',
    model: 'gpt-test-model',
    gatewayUrl: 'http://127.0.0.1:18796',
    gatewayToken: 'local-bearer-token-12345678901234567890',
    gatewayProvider: 'openai',
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options, body: JSON.parse(options.body) };
      return {
        ok: true,
        json: async () => ({
          id: 'hf-request-123',
          model: 'gpt-test-model',
          choices: [{ message: { content: 'Independent review proposal.' } }]
        })
      };
    }
  });

  assert.equal(captured.url, 'http://127.0.0.1:18796/v1/chat/completions');
  assert.equal(captured.options.headers.authorization, 'Bearer local-bearer-token-12345678901234567890');
  assert.equal(captured.options.redirect, 'error');
  assert.equal(captured.body.provider, 'openai');
  assert.equal(captured.body.model, 'gpt-test-model');
  assert.equal(result.state, 'completed');
  assert.equal(result.provider, 'openai');
  assert.equal(result.providerRequestId, 'hf-request-123');
  assert.equal(result.output, 'Independent review proposal.');
});

test('gateway adapter fails closed on authentication and empty-response errors', async () => {
  const base = {
    agent: { id: 'builder', objective: 'Implement a scoped patch.' },
    goal: 'Build.',
    model: 'gpt-test-model',
    gatewayUrl: 'http://127.0.0.1:18796',
    gatewayToken: 'local-bearer-token-12345678901234567890',
    gatewayProvider: 'openai'
  };
  const unauthorized = await invokeGatewayRuntime({
    ...base,
    fetchImpl: async () => ({ ok: false, status: 401 })
  });
  assert.equal(unauthorized.state, 'failed');
  assert.equal(unauthorized.error, 'gateway_unauthorized');

  const empty = await invokeGatewayRuntime({
    ...base,
    fetchImpl: async () => ({ ok: true, json: async () => ({ choices: [] }) })
  });
  assert.equal(empty.state, 'failed');
  assert.equal(empty.error, 'gateway_empty_response');
});

test('tailnet IP gateway health identifies direct transport without exposing the bearer token', async () => {
  await withServer({
    provider: 'heavenzfire-api',
    gatewayTransport: 'tailnet-ip',
    gatewayUrl: 'http://100.64.0.10:18796',
    gatewayToken: 'local-bearer-token-12345678901234567890',
    gatewayProvider: 'openai',
    model: 'gpt-test-model'
  }, async base => {
    const response = await fetch(base + '/health');
    const health = await response.json();
    assert.equal(health.gatewayTransport, 'tailnet-ip');
    assert.equal(health.execution, 'authenticated-tailnet-ip-heavenzfire-api');
    assert.equal(JSON.stringify(health).includes('local-bearer-token'), false);
  });
});

test('tailnet gateway health identifies HTTPS transport without exposing the bearer token', async () => {
  await withServer({
    provider: 'heavenzfire-api',
    gatewayTransport: 'tailnet-https',
    gatewayUrl: 'https://arm64-worker.example-tailnet.ts.net',
    gatewayToken: 'local-bearer-token-12345678901234567890',
    gatewayProvider: 'openai',
    model: 'gpt-test-model'
  }, async base => {
    const response = await fetch(base + '/health');
    const health = await response.json();
    assert.equal(health.gatewayTransport, 'tailnet-https');
    assert.equal(health.execution, 'authenticated-tailnet-https-heavenzfire-api');
    assert.equal(JSON.stringify(health).includes('local-bearer-token'), false);
  });
});

test('health reports the selected authenticated gateway provider without exposing its token', async () => {
  await withServer({
    provider: 'heavenzfire-api',
    gatewayUrl: 'http://127.0.0.1:18796',
    gatewayToken: 'local-bearer-token-12345678901234567890',
    gatewayProvider: 'openai',
    model: 'gpt-test-model'
  }, async base => {
    const response = await fetch(base + '/health');
    const health = await response.json();
    assert.equal(health.provider, 'openai');
    assert.equal(health.model, 'gpt-test-model');
    assert.equal(health.execution, 'authenticated-loopback-heavenzfire-api');
    assert.equal(JSON.stringify(health).includes('local-bearer-token'), false);
  });
});


test('task scheduler dispatches all role calls through the authenticated HeavenzFire API adapter', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-gateway-scheduler-test-'));
  let calls = 0;
  const app = createOrchestrator({
    port: 0,
    ledgerPath: path.join(directory, 'tasks.jsonl'),
    approvalVerifier: testApprovalVerifier,
    provider: 'heavenzfire-api',
    gatewayUrl: 'http://127.0.0.1:18796',
    gatewayToken: 'local-bearer-token-12345678901234567890',
    gatewayProvider: 'openai',
    model: 'gpt-test-model',
    fetchImpl: async (_url, options) => {
      calls += 1;
      assert.equal(options.headers.authorization, 'Bearer local-bearer-token-12345678901234567890');
      const request = JSON.parse(options.body);
      assert.equal(request.provider, 'openai');
      assert.equal(request.model, 'gpt-test-model');
      return {
        ok: true,
        json: async () => ({
          id: 'gateway-request-' + calls,
          model: 'gpt-test-model',
          choices: [{ message: { content: 'gateway-result-' + calls } }]
        })
      };
    }
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const address = app.server.address();
  const base = 'http://127.0.0.1:' + address.port;
  try {
    const created = await fetch(base + '/api/tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Exercise the hosted model adapter.' })
    });
    const task = (await created.json()).task;
    await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(taskApprovalPayload(task.id, 'Exercise the hosted model adapter.'))
    });
    const response = await fetch(base + '/api/tasks/' + task.id + '/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}'
    });
    assert.equal(response.status, 200);
    const result = (await response.json()).task;
    assert.equal(calls, 16);
    assert.equal(result.results.length, 16);
    assert.ok(result.results.every(item => item.provider === 'openai'));
    assert.equal(result.execution.provider, 'openai');
    assert.equal(result.execution.model, 'gpt-test-model');
    assert.equal(result.execution.providerRequestIds.length, 16);
    assert.equal(result.consensus.decision, 0);
    assert.equal(result.state, 'completed');
  } finally {
    await new Promise(resolve => app.server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('llama.cpp can run the validated sixteen-role dependency DAG when explicitly configured', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-llama-dag-test-'));
  const app = createOrchestrator({
    port: 0, ledgerPath: path.join(directory, 'tasks.jsonl'), approvalVerifier: testApprovalVerifier, runtimeEvidence: TEST_RUNTIME_EVIDENCE,
    provider: 'llama-cpp', executionModel: 'dependency-dag',
    llamaCppUrl: 'http://127.0.0.1:11800', model: 'heavenzfire-qwen-0.5b',
    invoke: async ({ agent }) => ({ agentId: agent.id, state: 'completed', output: roleOutputFor(agent.id), model: 'heavenzfire-qwen-0.5b' })
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + app.server.address().port;
  try {
    const health = await (await fetch(base + '/health')).json();
    assert.equal(health.execution, 'loopback-openai-compatible-llama.cpp-dependency-dag');
    assert.equal(health.timeoutPolicy, 'bounded-90000ms');
    assert.equal(health.maxParallel, 1);
    assert.equal(health.dispatchTelemetry.mode, 'single-slot-reject-when-busy');
    assert.equal(health.dispatchTelemetry.activeRuns, 0);
    assert.equal(health.dispatchTelemetry.waitingRuns, 0);
    assert.equal(health.dispatchTelemetry.waitingRunsAvailable, true);
    assert.equal(health.dispatchTelemetry.acceptedRuns, 0);
    const goal = 'Validate the local sixteen-role dependency DAG.';
    const created = await fetch(base + '/api/tasks', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ goal }) });
    const task = (await created.json()).task;
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify(taskApprovalPayload(task.id, goal)) });
    assert.equal(approved.status, 200);
    const response = await fetch(base + '/api/tasks/' + task.id + '/run', { method: 'POST', headers: {'content-type':'application/json'}, body: '{}' });
    assert.equal(response.status, 200, await response.clone().text());
    const result = (await response.json()).task;
    assert.equal(result.results.length, 16);
    assert.equal(result.execution.executionModel, 'dependency-dag');
    assert.equal(result.execution.provider, 'llama.cpp');
    assert.equal(result.execution.counts.completed, 16);
    assert.equal(result.consensus.decision, 0);
    assert.equal(result.consensus.code, 'VERIFICATION_NOT_RUN');
    const after = await (await fetch(base + '/health')).json();
    assert.equal(after.dispatchTelemetry.acceptedRuns, 1);
    assert.equal(after.dispatchTelemetry.completedRuns, 1);
    assert.equal(after.dispatchTelemetry.failedRuns, 0);
    assert.equal(after.dispatchTelemetry.activeRuns, 0);
    assert.equal(after.dispatchTelemetry.roleDispatches, 16);
    assert.equal(after.dispatchTelemetry.roleTerminalEvents, 16);
    assert.equal(after.dispatchTelemetry.activeRoles, 0);
    assert.equal(after.dispatchTelemetry.pendingUndispatchedRoles, 0);
    assert.ok(Object.values(after.dispatchTelemetry.roleStates).every(state => state.status === 'completed' && state.dispatchedAt && state.terminalAt));
  } finally { await new Promise(resolve => app.server.close(resolve)); fs.rmSync(directory, { recursive: true, force: true }); }
});
test('configured API bearer token protects every task API route with constant-time credential validation', async () => {
  const token = 'test-api-token-abcdefghijklmnopqrstuvwxyz-123456';
  await withServer({ apiToken: token }, async base => {
    const healthResponse = await fetch(base + '/health');
    const health = await healthResponse.json();
    assert.equal(health.authConfigured, true);

    const denied = await fetch(base + '/api/tasks');
    assert.equal(denied.status, 401);
    assert.equal((await denied.json()).error, 'bearer_token_required');

    const wrong = await fetch(base + '/api/tasks', { headers: { authorization: 'Bearer ' + token + 'x' } });
    assert.equal(wrong.status, 403);
    assert.equal((await wrong.json()).error, 'invalid_bearer_token');

    const accepted = await fetch(base + '/api/tasks', { headers: { authorization: 'Bearer ' + token } });
    assert.equal(accepted.status, 200);
  });
});

test('approval context must bind to the exact task URL identity and goal digest', async () => {
  await withServer({}, async base => {
    const goal = 'Bind approval to the exact task record.';
    const created = await fetch(base + '/api/tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal })
    });
    const task = (await created.json()).task;
    const response = await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        approve: true,
        approvalContext: {
          taskId: '99999999-2222-4333-8444-555555555555',
          goalHash: crypto.createHash('sha256').update(goal).digest('hex')
        },
        approvalEvidence: TEST_APPROVAL_EVIDENCE,
        sessionPolicy: TEST_SESSION_POLICY
      })
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'approval_context_mismatch');
    assert.equal(await appState(fetch(base + '/api/tasks')), 'proposed');
  });
});

function appState(responsePromise) {
  return responsePromise.then(async response => {
    const data = await response.json();
    return data.tasks[0].state;
  });
}


test('DPAPI HMAC verifier approves only a signed, task-bound proposal through authenticated API', async () => {
  const { createDpapiApprovalVerifier, signApprovalEvidence } = require('./dpapi-approval-verifier.cjs');
  const key = crypto.randomBytes(32).toString('base64');
  const token = 'integration-api-token-abcdefghijklmnopqrstuvwxyz-123456';
  const baseVerifier = createDpapiApprovalVerifier(key);
  let verifierCalls = 0;
  const verifier = async input => { verifierCalls += 1; return baseVerifier(input); };
  await withServer({ approvalVerifier: verifier, apiToken: token }, async base => {
    const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + token };
    const goal = 'Run the signed approval integration test.';
    const created = await fetch(base + '/api/tasks', { method: 'POST', headers, body: JSON.stringify({ goal }) });
    assert.equal(created.status, 201);
    const task = (await created.json()).task;
    const sessionPolicy = TEST_SESSION_POLICY;
    const policyHash = testPolicyHash(sessionPolicy);
    const goalHash = testPolicyBoundGoalHash(goal, policyHash);
    const approvalEvidence = signApprovalEvidence(key, {
      action: 'execute_task',
      taskId: task.id,
      goalHash,
      approvalId: crypto.randomUUID(),
      approvedBy: 'ZDH\\rucke',
      reason: 'Reviewed the exact task and authorized the test execution.',
      issuedAt: new Date().toISOString()
    });
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST',
      headers,
      body: JSON.stringify({ approve: true, approvalContext: { taskId: task.id, goalHash }, approvalEvidence, sessionPolicy })
    });
    assert.equal(approved.status, 200);
    const approvedBody = await approved.json();
    assert.equal(approvedBody.task.state, 'approved');
    assert.equal(Object.prototype.hasOwnProperty.call(approvedBody.task, 'approvalEvidence'), false);
    const run = await fetch(base + '/api/tasks/' + task.id + '/run', { method: 'POST', headers, body: '{}' });
    assert.equal(run.status, 200);
    const result = (await run.json()).task;
    assert.equal(result.state, 'completed');
    assert.equal(result.approval.method, 'dpapi-hmac-sha256-interactive');
    assert.equal(result.approval.approvedBy, 'ZDH\\rucke');
    assert.equal(verifierCalls, 2, 'signed approval must be checked at approval and execution');
  });
});


test('approved dependency-DAG run persists role checkpoints before inference and final results', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-role-checkpoint-test-'));
  const ledgerPath = path.join(directory, 'tasks.jsonl');
  const ledger = createTaskLedger({ filePath: ledgerPath });
  let observedRunningCheckpoint = false;
  const goal = 'Verify role-by-role durable checkpoints.';
  const app = createOrchestrator({
    port: 0,
    ledgerPath,
    approvalVerifier: testApprovalVerifier,
    runtimeEvidence: TEST_RUNTIME_EVIDENCE,
    invoke: async ({ agent }) => {
      const saved = ledger.load().find(task => task.goal === goal);
      if (saved && saved.state === 'running' && saved.results.some(item => item.agentId === agent.id && item.state === 'running')) observedRunningCheckpoint = true;
      return { agentId: agent.id, state: 'completed', output: roleOutputFor(agent.id) };
    }
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + app.server.address().port;
  try {
    const created = await fetch(base + '/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal }) });
    const task = (await created.json()).task;
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(taskApprovalPayload(task.id, goal)) });
    assert.equal(approved.status, 200);
    const ran = await fetch(base + '/api/tasks/' + task.id + '/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(ran.status, 200);
    assert.equal(observedRunningCheckpoint, true);
    const saved = ledger.load().find(item => item.id === task.id);
    assert.equal(saved.state, 'completed');
    assert.equal(saved.results.length, 16);
    assert.ok(saved.results.every(item => item.state === 'completed'));
    const architect = saved.results.find(item => item.agentId === 'architect');
    assert.equal(architect.roleSpecificity?.roleSpecificityPassed, true);
    assert.equal(architect.roleSpecificityPassed, true);
    assert.equal(architect.roleSignalPassed, true);
    assert.deepEqual(architect.roleSignals, ['role_specificity_passed']);
    assert.equal(architect.requiredRoleSignals, 1);
  } finally {
    await new Promise(resolve => app.server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});


test('dispatch telemetry records role identity and rejects busy runs without queueing', async () => {
  const dispatchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dispatch-metrics-'));
  let releaseFirstRole;
  let markFirstRoleEntered;
  const firstRoleEntered = new Promise(resolve => { markFirstRoleEntered = resolve; });
  const app = createOrchestrator({
    port: 0,
    ledgerPath: path.join(dispatchDir, 'tasks.jsonl'),
    approvalVerifier: testApprovalVerifier,
    runtimeEvidence: TEST_RUNTIME_EVIDENCE,
    invoke: async ({ agent }) => {
      if (agent.id === 'architect') {
        markFirstRoleEntered();
        await new Promise(resolve => { releaseFirstRole = resolve; });
      }
      return { agentId: agent.id, state: 'completed', output: roleOutputFor(agent.id) };
    }
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + app.server.address().port;
  try {
    async function approvedTask(goal) {
      const created = await fetch(base + '/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal }) });
      const task = (await created.json()).task;
      const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(taskApprovalPayload(task.id, goal)) });
      assert.equal(approved.status, 200);
      return task;
    }
    const first = await approvedTask('First dispatch telemetry run.');
    const firstRun = fetch(base + '/api/tasks/' + first.id + '/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const firstRunGate = await Promise.race([
      firstRoleEntered.then(() => ({ entered: true })),
      firstRun.then(async response => ({ entered: false, status: response.status, body: await response.clone().text() }))
    ]);
    assert.equal(firstRunGate.entered, true, 'first run exited before architect dispatch: ' + JSON.stringify(firstRunGate));
    const second = await approvedTask('Second run must be rejected while the slot is occupied.');
    const rejected = await fetch(base + '/api/tasks/' + second.id + '/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(rejected.status, 429);
    const busyHealth = await (await fetch(base + '/health')).json();
    assert.equal(busyHealth.dispatchTelemetry.activeRuns, 1);
    assert.equal(busyHealth.dispatchTelemetry.waitingRuns, 0);
    assert.equal(busyHealth.dispatchTelemetry.rejectedBusyRuns, 1);
    assert.equal(busyHealth.dispatchTelemetry.activeRoles, 1);
    assert.equal(busyHealth.dispatchTelemetry.roleStates.architect.status, 'running');
    assert.ok(busyHealth.dispatchTelemetry.roleStates.architect.dispatchedAt);
    releaseFirstRole();
    const finished = await firstRun;
    assert.equal(finished.status, 200);
    const finalHealth = await (await fetch(base + '/health')).json();
    assert.equal(finalHealth.dispatchTelemetry.activeRuns, 0);
    assert.equal(finalHealth.dispatchTelemetry.activeRoles, 0);
    assert.equal(finalHealth.dispatchTelemetry.acceptedRuns, 1);
    assert.equal(finalHealth.dispatchTelemetry.rejectedBusyRuns, 1);
    assert.ok(finalHealth.dispatchTelemetry.lastRunDurationMs >= 0);
  } finally {
    if (releaseFirstRole) releaseFirstRole();
    await new Promise(resolve => app.server.close(resolve));
    fs.rmSync(dispatchDir, { recursive: true, force: true });
  }
});


test('Orchestrator run acquires the shared lease and records the braided role plan', async () => {
  const calls = [];
  const topologyBridge = {
    health: () => ({ enabled: true, revision: 1 }),
    snapshot: () => ({ schema: 'test-network', nodes: [], links: [] }),
    rodinPlan: () => ({ schema: 'test-vortex', mode: 'DISCRETE_TOPOLOGY_PLAN' }),
    planRoleDag: roles => ({ schema: 'test-role-braid', mode: 'BRAIDED_ROLE_DAG', ok: true, roleCount: roles.length, routes: [], blocked: [] }),
    setValve: (...args) => { calls.push(['valve', ...args]); return { links: [] }; },
    route: (...args) => ({ mode: 'BRAIDED_OPEN_PATH', args }),
    quantumHealth: async () => ({ ok: true, backends: { simulator: { execution_mode: 'simulation' } } }),
    runQuantumExperiment: async options => ({ execution_mode: 'simulation', shots: options.shots || 1024 }),
    claimTask: async request => { calls.push(['claim', request]); return { registryTaskId: 'registry-task-001' }; },
    startHeartbeat: () => ({ stop: async () => { calls.push(['heartbeat-stop']); return null; } }),
    completeTask: async (...args) => { calls.push(['complete', ...args]); return { status: 'completed' }; },
    failTask: async (...args) => { calls.push(['fail', ...args]); return { status: 'failed' }; }
  };
  await withServer({
    provider: 'llama-cpp', executionModel: 'dependency-dag', llamaCppUrl: 'http://127.0.0.1:11800',
    topologyBridge
  }, async base => {
    const goal = 'Exercise the braided orchestrator integration.';
    const created = await fetch(base + '/api/tasks', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal })
    });
    const task = (await created.json()).task;
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(taskApprovalPayload(task.id, goal))
    });
    assert.equal(approved.status, 200);
    const run = await fetch(base + '/api/tasks/' + task.id + '/run', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
    });
    assert.equal(run.status, 200);
    const result = (await run.json()).task;
    assert.equal(result.state, 'completed');
    assert.equal(result.execution.topology.mode, 'BRAIDED_ROLE_DAG');
    assert.equal(result.execution.sharedRegistry.taskId, 'registry-task-001');
    assert.ok(calls.some(item => item[0] === 'claim' && item[1].taskId === task.id));
    assert.ok(calls.some(item => item[0] === 'heartbeat-stop'));
    assert.ok(calls.some(item => item[0] === 'complete' && item[1] === 'registry-task-001'));
    assert.equal(calls.some(item => item[0] === 'fail'), false);
  });
});

test('Orchestrator refuses to dispatch when all braided dependency lanes are closed', async () => {
  let claimed = false;
  const topologyBridge = {
    health: () => ({ enabled: true }),
    planRoleDag: () => ({ ok: false, mode: 'BLOCKED', blocked: [{ from: 'architect', to: 'planner' }] }),
    claimTask: async () => { claimed = true; return { registryTaskId: 'should-not-claim' }; },
    startHeartbeat: () => ({ stop: async () => null }),
    failTask: async () => {}
  };
  await withServer({
    provider: 'llama-cpp', executionModel: 'dependency-dag', llamaCppUrl: 'http://127.0.0.1:11800',
    topologyBridge
  }, async base => {
    const goal = 'Blocked by closed nodlinks.';
    const created = await fetch(base + '/api/tasks', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal })
    });
    const task = (await created.json()).task;
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(taskApprovalPayload(task.id, goal))
    });
    assert.equal(approved.status, 200);
    const run = await fetch(base + '/api/tasks/' + task.id + '/run', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
    });
    assert.equal(run.status, 409);
    assert.equal((await run.json()).error, 'topology_dependencies_blocked');
    assert.equal(claimed, false);
  });
});

test('Orchestrator exposes valve controls, route planning, Rodin plan, and quantum simulator endpoints', async () => {
  const calls = [];
  const topologyBridge = {
    health: () => ({ enabled: true, revision: 7 }),
    snapshot: () => ({ schema: 'test-network', revision: 7, nodes: [], links: [] }),
    rodinPlan: () => ({ schema: 'test-vortex', doubling: [1, 2, 4, 8, 7, 5, 1] }),
    planRoleDag: () => ({ ok: true, routes: [] }),
    setValve: (...args) => { calls.push(args); return { revision: 8 }; },
    route: (...args) => ({ mode: 'BRAIDED_OPEN_PATH', args }),
    quantumHealth: async () => ({ ok: true, backends: { simulator: { execution_mode: 'simulation' } } }),
    runQuantumExperiment: async options => ({ execution_mode: 'simulation', kind: options.kind, shots: options.shots })
  };
  await withServer({ topologyBridge }, async base => {
    const topology = await fetch(base + '/api/topology');
    assert.equal(topology.status, 200);
    assert.equal((await topology.json()).roleDag.ok, true);
    const rodin = await fetch(base + '/api/topology/rodin');
    assert.deepEqual((await rodin.json()).doubling, [1, 2, 4, 8, 7, 5, 1]);
    const valve = await fetch(base + '/api/topology/links/architect%3Eplanner%40inner/valves', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ end: 'a', valve: 'egress', open: false })
    });
    assert.equal(valve.status, 200);
    assert.deepEqual(calls[0], ['architect>planner@inner', 'a', 'egress', false]);
    const route = await fetch(base + '/api/topology/route', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ from: 'architect', to: 'planner' })
    });
    assert.equal((await route.json()).mode, 'BRAIDED_OPEN_PATH');
    const quantumHealth = await fetch(base + '/api/quantum/health');
    assert.equal((await quantumHealth.json()).backends.simulator.execution_mode, 'simulation');
    const experiment = await fetch(base + '/api/quantum/experiments/bell', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ shots: 128, seed: 369 })
    });
    assert.equal(experiment.status, 200);
    assert.equal((await experiment.json()).shots, 128);
  });
});


test('end-to-end orchestrator uses the real nodlink network and Python shared registry', async () => {
  const { ROLES } = require('../QuantumLab/sixteen-role-orchestrator.cjs');
  const { createQuantumOrchestratorBridge } = require('../QuantumLab/quantum-orchestrator-bridge.cjs');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-orchestrator-e2e-'));
  const registryRoot = path.join(temp, 'registry');
  const topologyStatePath = path.join(temp, 'nodlinks.json');
  const topologyBridge = createQuantumOrchestratorBridge({
    root: path.join(__dirname, '..', 'QuantumLab'),
    roles: ROLES,
    registryRoot,
    topologyStatePath,
    quantumOutput: path.join(temp, 'quantum-results'),
    leaseSeconds: 15
  });
  try {
    await withServer({
      provider: 'llama-cpp', executionModel: 'dependency-dag', llamaCppUrl: 'http://127.0.0.1:11800',
      topologyBridge
    }, async base => {
      const goal = 'Run the sixteen-role DAG through the persisted braided nodlink topology.';
      const created = await fetch(base + '/api/tasks', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal })
      });
      const task = (await created.json()).task;
      const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(taskApprovalPayload(task.id, goal))
      });
      assert.equal(approved.status, 200);
      const run = await fetch(base + '/api/tasks/' + task.id + '/run', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
      });
      assert.equal(run.status, 200, await run.clone().text());
      const result = (await run.json()).task;
      assert.equal(result.state, 'completed');
      assert.equal(result.execution.sharedRegistry.status, 'completed');
      assert.equal(result.execution.topology.mode, 'BRAIDED_ROLE_DAG');
      assert.equal(result.execution.topology.roleCount, 16);
    });
    const registry = JSON.parse(fs.readFileSync(path.join(registryRoot, 'tasks.json'), 'utf8'));
    assert.equal(registry.tasks.length, 1);
    assert.equal(registry.tasks[0].idempotency_key, registry.tasks[0].payload.taskId);
    assert.equal(registry.tasks[0].status, 'completed');
    const network = JSON.parse(fs.readFileSync(topologyStatePath, 'utf8'));
    assert.equal(network.nodes.length, 16);
    assert.ok(network.links.length > 0);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('PeerLink provider requires a bearer token and is available when configured', async () => {
  assert.throws(() => createOrchestrator({ provider: 'peerlink', peerLinkToken: '' }), /peerlink_bearer_token_required/);
  await withServer({ provider: 'peerlink', peerLinkToken: 'p'.repeat(32) }, async base => {
    const response = await fetch(base + '/health');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).agentRoles, 16);
  });
});

test('PeerLink DAG adapter forwards the full role prompt and rejects redirects', async () => {
  const requests = [];
  const result = await invokePeerLinkRuntime({
    agent: { id: 'architect', objective: 'Define interfaces.' },
    goal: 'Review the dashboard and mesh bridge.', model: 'remote-qwen',
    prompt: 'FULL ROLE CONTRACT PROMPT', systemPrompt: 'bounded system policy',
    maxTokens: 96, peerLinkUrl: 'http://127.0.0.1:18990', peerLinkToken: 'p'.repeat(32),
    fetchImpl: async (url, options) => {
      requests.push({ url: String(url), options });
      if (String(url).endsWith('/v1/tasks')) return { ok: true, json: async () => ({ ok: true }) };
      return { ok: true, json: async () => ({ ok: true, task: { status: 'COMPLETED', result: { response: 'peer output', model: 'remote-qwen' }, peer_id: 'worker-1' } }) };
    }
  });
  const submitted = JSON.parse(requests[0].options.body);
  assert.equal(submitted.task.payload.messages[0].content, 'bounded system policy');
  assert.equal(submitted.task.payload.messages[1].content, 'FULL ROLE CONTRACT PROMPT');
  assert.equal(submitted.task.payload.max_tokens, 96);
  assert.equal(requests[0].options.redirect, 'error');
  assert.equal(result.state, 'completed');
  assert.equal(result.output, 'peer output');
});

test('gateway dependency DAG uses the authenticated gateway rather than the llama.cpp endpoint', async () => {
  const requests = [];
  await withServer({
    provider: 'heavenzfire-api', executionModel: 'dependency-dag', invoke: undefined,
    gatewayUrl: 'http://127.0.0.1:18796', gatewayToken: 'g'.repeat(40),
    gatewayProvider: 'openai', llamaCppUrl: 'http://127.0.0.1:18080',
    fetchImpl: async (url, options) => {
      requests.push({ url: String(url), options, body: JSON.parse(options.body) });
      const user = JSON.parse(options.body).messages[1].content;
      const roleLine = user.split(String.fromCharCode(10)).find(line => line.startsWith('Role:')) || '';
      const roleId = /\(([^)]+)\)/.exec(roleLine)?.[1] || 'architect';
      return { ok: true, status: 200, json: async () => ({ id: 'gateway-' + roleId, model: 'gateway-model', choices: [{ message: { content: roleOutputFor(roleId) } }] }) };
    }
  }, async base => {
    const created = await fetch(base + '/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal: 'Review the dashboard and mesh bridge integration.' }) });
    const task = (await created.json()).task;
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(taskApprovalPayload(task.id, task.goal)) });
    assert.equal(approved.status, 200);
    const ran = await fetch(base + '/api/tasks/' + task.id + '/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(ran.status, 200, await ran.clone().text());
  });
  assert.equal(requests.length, 16);
  assert.ok(requests.every(request => request.url === 'http://127.0.0.1:18796/v1/chat/completions'));
  assert.ok(requests.every(request => request.options.redirect === 'error'));
  assert.ok(requests.every(request => request.body.provider === 'openai'));
});

test('concurrent approval requests cannot overwrite the first verified approval', async () => {
  const pending = [];
  const approvalVerifier = async ({ subject }) => new Promise(resolve => pending.push(() => resolve({
    approved: true, approvalId: 'approval-' + subject.taskId, approvedBy: 'verified-test-operator',
    reason: 'Exact task approved in test.', method: 'test-verifier', verifiedAt: '2026-12-01T00:00:00.000Z'
  })));
  await withServer({ approvalVerifier }, async base => {
    const goal = 'Serialize approval for the dashboard and mesh bridge task.';
    const created = await fetch(base + '/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal }) });
    const task = (await created.json()).task;
    const url = base + '/api/tasks/' + task.id + '/approve';
    const options = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(taskApprovalPayload(task.id, goal)) };
    const first = fetch(url, options);
    const second = fetch(url, options);
    while (pending.length < 2) await new Promise(resolve => setTimeout(resolve, 1));
    pending[0]();
    const firstResponse = await first;
    pending[1]();
    const secondResponse = await second;
    assert.equal(firstResponse.status, 200);
    assert.equal(secondResponse.status, 409);
    assert.equal((await (await fetch(base + '/api/tasks')).json()).tasks.find(item => item.id === task.id).state, 'approved');
  });
});

test('explicitly disabled approval verifier fails closed even when the process environment is isolated', async () => {
  await withServer({ approvalVerifier: null }, async base => {
    const goal = 'Approval must fail closed without a trusted verifier.';
    const created = await fetch(base + '/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal }) });
    const task = (await created.json()).task;
    const response = await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(taskApprovalPayload(task.id, goal))
    });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'trusted_approval_verifier_not_configured');
  });
});

test('oversized DAG goal is rejected before registry claim or inference', async () => {
  let claims = 0;
  const topologyBridge = {
    planRoleDag: () => ({ ok: true, routes: [] }),
    claimTask: async ({ taskId }) => { claims += 1; return { registryTaskId: taskId }; },
    startHeartbeat: () => ({ stop: async () => null }),
    completeTask: async () => ({}), failTask: async () => ({}),
    quantumHealth: async () => ({ ok: true }), runQuantumExperiment: async () => ({ ok: true })
  };
  await withServer({ executionModel: 'dependency-dag', topologyBridge }, async base => {
    const goal = 'x'.repeat(1201);
    const created = await fetch(base + '/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal }) });
    const task = (await created.json()).task;
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(taskApprovalPayload(task.id, goal)) });
    assert.equal(approved.status, 200);
    const response = await fetch(base + '/api/tasks/' + task.id + '/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(response.status, 413);
    assert.equal((await response.json()).error, 'goal_exceeds_dependency_dag_prompt_budget');
  });
  assert.equal(claims, 0);
});

test('restored legacy approved tasks require fresh trusted approval', async () => {
  const id = '11111111-2222-4333-8444-555555555555';
  let stored = [{ id, goal: 'Legacy task requiring reapproval.', state: 'approved', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' }];
  const ledger = { load: () => stored.map(task => ({ ...task })), save: task => { stored = stored.filter(item => item.id !== task.id).concat([{ ...task }]); } };
  await withServer({ ledger }, async base => {
    const response = await fetch(base + '/api/tasks');
    const task = (await response.json()).tasks.find(item => item.id === id);
    assert.equal(task.state, 'proposed');
    assert.equal(task.approval, null);
  });
});

test('single execution slot is reserved while shared registry claim is pending', async () => {
  const topologyBridge = {
    planRoleDag: () => ({ ok: true, routes: [] }),
    claimTask: async ({ taskId }) => { await new Promise(resolve => setTimeout(resolve, 100)); return { registryTaskId: taskId }; },
    startHeartbeat: () => ({ stop: async () => null }),
    completeTask: async () => ({}), failTask: async () => ({}),
    quantumHealth: async () => ({ ok: true }), runQuantumExperiment: async () => ({ ok: true })
  };
  await withServer({ topologyBridge }, async base => {
    const tasks = [];
    for (let i = 0; i < 2; i++) {
      const goal = 'Run the dashboard and mesh bridge review ' + i + '.';
      const created = await fetch(base + '/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal }) });
      const task = (await created.json()).task;
      const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(taskApprovalPayload(task.id, goal)) });
      assert.equal(approved.status, 200);
      tasks.push(task);
    }
    const firstRun = fetch(base + '/api/tasks/' + tasks[0].id + '/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    await new Promise(resolve => setTimeout(resolve, 10));
    const secondRun = await fetch(base + '/api/tasks/' + tasks[1].id + '/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(secondRun.status, 429);
    assert.equal((await firstRun).status, 200);
  });
});

test('topology closure during an asynchronous registry claim blocks inference', async () => {
  let planCalls = 0;
  let inferenceCalls = 0;
  let failedClaims = 0;
  const topologyBridge = {
    planRoleDag: () => (++planCalls === 1 ? { ok: true, routes: [] } : { ok: false, blocked: [{ roleId: 'builder', dependencyId: 'planner' }] }),
    claimTask: async ({ taskId }) => ({ registryTaskId: taskId }),
    startHeartbeat: () => { throw new Error('heartbeat must not start after topology closes'); },
    failTask: async () => { failedClaims += 1; return {}; },
    completeTask: async () => ({}),
    quantumHealth: async () => ({ ok: true }), runQuantumExperiment: async () => ({ ok: true })
  };
  await withServer({ topologyBridge, invoke: async ({ agent }) => {
    inferenceCalls += 1;
    return { agentId: agent.id, state: 'completed', output: roleOutputFor(agent.id) };
  } }, async base => {
    const goal = 'Run a dashboard and mesh bridge dependency review.';
    const created = await fetch(base + '/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal }) });
    const task = (await created.json()).task;
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(taskApprovalPayload(task.id, goal)) });
    assert.equal(approved.status, 200);
    const response = await fetch(base + '/api/tasks/' + task.id + '/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, 'topology_changed_during_claim');
  });
  assert.equal(planCalls, 2);
  assert.equal(inferenceCalls, 0);
  assert.equal(failedClaims, 1);
});

test('task remains non-verifiable until the shared registry accepts completion', async () => {
  let signalComplete, releaseComplete;
  const completeStarted = new Promise(resolve => { signalComplete = resolve; });
  const completeGate = new Promise(resolve => { releaseComplete = resolve; });
  const topologyBridge = {
    planRoleDag: () => ({ ok: true, routes: [] }),
    claimTask: async ({ taskId }) => ({ registryTaskId: taskId }),
    startHeartbeat: () => ({ stop: async () => null }),
    completeTask: async () => { signalComplete(); await completeGate; return {}; },
    failTask: async () => ({}), quantumHealth: async () => ({ ok: true }), runQuantumExperiment: async () => ({ ok: true })
  };
  await withServer({ topologyBridge }, async base => {
    const goal = 'Verify terminal ordering for dashboard and mesh bridge.';
    const created = await fetch(base + '/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal }) });
    const task = (await created.json()).task;
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(taskApprovalPayload(task.id, goal)) });
    assert.equal(approved.status, 200);
    const running = fetch(base + '/api/tasks/' + task.id + '/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    await completeStarted;
    const snapshot = await (await fetch(base + '/api/tasks')).json();
    assert.equal(snapshot.tasks.find(item => item.id === task.id).state, 'running');
    releaseComplete();
    assert.equal((await running).status, 200);
  });
});


test('Ollama adapter enforces loopback and forwards role prompt and token budget', async () => {
  let captured;
  const result = await invokeLocalRuntime({
    agent: { id: 'architect', objective: 'Define component boundaries.' },
    goal: 'Review the bounded local adapter.',
    model: 'qwen2.5:0.5b',
    ollamaUrl: 'http://127.0.0.1:11434',
    prompt: 'Use the supplied architecture context and return the architect contract.',
    systemPrompt: 'You are a bounded architect. Do not invent facts.',
    maxTokens: 96,
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options, body: JSON.parse(options.body) };
      return {
        ok: true,
        json: async () => ({ model: 'qwen2.5:0.5b', message: { content: 'Bounded Ollama response.' } })
      };
    }
  });
  assert.equal(result.state, 'completed');
  assert.equal(result.output, 'Bounded Ollama response.');
  assert.equal(captured.url, 'http://127.0.0.1:11434/api/chat');
  assert.equal(captured.options.redirect, 'error');
  assert.equal(captured.body.options.num_predict, 96);
  assert.equal(captured.body.messages[0].content, 'You are a bounded architect. Do not invent facts.');
  assert.equal(captured.body.messages[1].content, 'Use the supplied architecture context and return the architect contract.');
  await assert.rejects(() => invokeLocalRuntime({
    agent: { id: 'architect', objective: 'test' }, goal: 'test', model: 'm',
    ollamaUrl: 'http://192.168.1.20:11434',
    fetchImpl: async () => { throw new Error('must not fetch'); }
  }), /ollama_must_use_http_loopback_without_credentials/);
});


test('PeerLink provider dispatches the approved 16-role DAG through the authenticated worker transport boundary', async () => {
  let active = 0;
  let peak = 0;
  await withServer({
    provider: 'peerlink',
    peerLinkUrl: 'http://127.0.0.1:18990',
    peerLinkToken: 'p'.repeat(32),
    fetchImpl: async input => {
      assert.equal(new URL(input).pathname, '/health');
      return { ok: true, json: async () => ({ peers_online: 1, active_leases: 0 }) };
    },
    invoke: async ({ agent }) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 1));
      active--;
      return { state: 'completed', output: roleOutputFor(agent.id), model: 'worker-model' };
    }
  }, async base => {
    const health = await (await fetch(base + '/health')).json();
    assert.equal(health.provider, 'peerlink');
    assert.equal(health.execution, 'authenticated-peerlink-worker-queue-dependency-dag');
    assert.equal(health.maxParallel, 1);

    const goal = 'Validate the LocalOrchestrator and PeerLink inference runtime worker execution path.';
    const created = await fetch(base + '/api/tasks', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal })
    });
    assert.equal(created.status, 201);
    const task = (await created.json()).task;
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(taskApprovalPayload(task.id, goal))
    });
    assert.equal(approved.status, 200);
    const ran = await fetch(base + '/api/tasks/' + task.id + '/run', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
    });
    assert.equal(ran.status, 200, await ran.clone().text());
    const result = await ran.json();
    assert.equal(result.completedRoles, 16);
    assert.equal(result.failedRoles, 0);
    assert.equal(result.task.execution.executionModel, 'dependency-dag');
    assert.equal(result.task.execution.provider, 'peerlink');
    assert.equal(result.task.execution.maxParallel, 1);
    assert.equal(result.task.results.length, 16);
    assert.equal(result.task.consensus.label, 'ABSTAIN');
    assert.equal(peak, 1);
  });
});


test('PeerLink-backed orchestrator completes a real 16-role hub-agent round trip', async t => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-peerlink-e2e-'));
  const token = 'e'.repeat(48);
  const hub = createPeerLinkHub({
    token, host: '127.0.0.1', port: 0,
    journalPath: path.join(tempDir, 'peerlink-events.jsonl')
  });
  const address = await hub.listen();
  const hubUrl = 'http://127.0.0.1:' + address.port + '/';
  const workerFetch = async (input, init) => {
    const url = new URL(input);
    if (url.pathname === '/v1/chat/completions') {
      const body = JSON.parse(init.body);
      assert.equal(body.max_tokens, 384);
      assert.equal(body.temperature, 0);
      const userText = body.messages.find(message => message.role === 'user')?.content || '';
      assert.match(userText, /ROLE-SPECIFIC OUTPUT CONTRACT:/);
      const roleId = /Role: [^(]+\(([a-z0-9-]+)\)/.exec(userText)?.[1] || /Role: ([a-z0-9-]+)/.exec(userText)?.[1];
      return {
        ok: true, status: 200,
        json: async () => ({
          model: 'peerlink-test-model',
          choices: [{ message: { content: roleOutputFor(roleId) } }]
        })
      };
    }
    return fetch(input, init);
  };
  const agent = createPeerLinkAgent({
    hubUrl, token, peerId: 'integration-test-worker',
    inferenceUrl: 'http://127.0.0.1:11800',
    model: 'peerlink-test-model', fetchImpl: workerFetch
  });
  let stopping = false;
  let pollerError = null;
  try {
    await agent.connect();
    const poller = (async () => {
      while (!stopping) {
        try { await agent.runOnce(); }
        catch (error) { pollerError = error; break; }
        await new Promise(resolve => setTimeout(resolve, 2));
      }
    })();
    await withServer({
      provider: 'peerlink',
      peerLinkUrl: hubUrl,
      peerLinkToken: token,
      peerLinkTimeoutMs: 20000,
      invoke: null
    }, async base => {
      const goal = 'Run the complete 16-role integration check for the LocalOrchestrator and PeerLink inference runtime.';
      const created = await fetch(base + '/api/tasks', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal })
      });
      assert.equal(created.status, 201);
      const task = (await created.json()).task;
      const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(taskApprovalPayload(task.id, goal))
      });
      assert.equal(approved.status, 200);
      const ran = await fetch(base + '/api/tasks/' + task.id + '/run', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
      });
      assert.equal(ran.status, 200, await ran.clone().text());
      const result = await ran.json();
      assert.equal(result.completedRoles, 16);
      assert.equal(result.failedRoles, 0);
      assert.equal(result.task.execution.provider, 'peerlink');
      assert.equal(result.task.execution.maxParallel, 1);
      assert.equal(result.task.results.length, 16);
      assert.equal(result.task.results.every(record => record.state === 'completed'), true);
      assert.equal(result.task.consensus.label, 'ABSTAIN');
      assert.equal(pollerError, null);
    });
    const hubHealth = await (await fetch(new URL('/health', hubUrl))).json();
    assert.equal(hubHealth.peers_online, 1);
    assert.equal(hubHealth.queued_tasks, 0);
    assert.equal(hubHealth.active_leases, 0);
    stopping = true;
    await poller;
  } finally {
    stopping = true;
    agent.stop();
    await hub.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});


test('PeerLink provider fails closed without a valid token or secure hub URL', () => {
  assert.throws(() => createOrchestrator({
    provider: 'peerlink', peerLinkUrl: 'http://127.0.0.1:18990', peerLinkToken: ''
  }), /peerlink_bearer_token_required/);
  assert.throws(() => createOrchestrator({
    provider: 'peerlink', peerLinkUrl: 'http://192.168.1.20:18990', peerLinkToken: 'p'.repeat(32)
  }), /peerlink_url_must_be_https_or_loopback/);
  assert.throws(() => createOrchestrator({
    provider: 'peerlink', peerLinkUrl: 'http://127.0.0.1:18990',
    peerLinkToken: 'p'.repeat(32), peerLinkTimeoutMs: 120001
  }), /peerlink_timeout_must_be_1000_to_120000/);
});


test('PeerLink DAG scales concurrency to currently available worker peers', async () => {
  let active = 0;
  let peak = 0;
  await withServer({
    provider: 'peerlink',
    peerLinkUrl: 'http://127.0.0.1:18990',
    peerLinkToken: 'p'.repeat(32),
    fetchImpl: async input => {
      assert.equal(new URL(input).pathname, '/health');
      return { ok: true, json: async () => ({ peers_online: 3, active_leases: 1 }) };
    },
    invoke: async ({ agent }) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active--;
      return { state: 'completed', output: roleOutputFor(agent.id), model: 'worker-model' };
    }
  }, async base => {
    const health = await (await fetch(base + '/health')).json();
    assert.equal(health.peerLinkWorkersOnline, 3);
    assert.equal(health.peerLinkActiveLeases, 1);
    assert.equal(health.peerLinkAvailableWorkers, 2);
    assert.equal(health.maxParallel, 2);
    const goal = 'Validate LocalOrchestrator and PeerLink inference runtime worker-pool scaling.';
    const created = await fetch(base + '/api/tasks', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal })
    });
    const task = (await created.json()).task;
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(taskApprovalPayload(task.id, goal))
    });
    assert.equal(approved.status, 200);
    const ran = await fetch(base + '/api/tasks/' + task.id + '/run', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
    });
    assert.equal(ran.status, 200, await ran.clone().text());
    const result = await ran.json();
    assert.equal(result.completedRoles, 16);
    assert.equal(result.failedRoles, 0);
    assert.equal(result.task.execution.maxParallel, 2);
  });
  assert.equal(peak, 2);
});

test('PeerLink run remains approved and undispatched when no worker is available', async () => {
  let invoked = 0;
  await withServer({
    provider: 'peerlink',
    peerLinkUrl: 'http://127.0.0.1:18990',
    peerLinkToken: 'p'.repeat(32),
    fetchImpl: async input => {
      assert.equal(new URL(input).pathname, '/health');
      return { ok: true, json: async () => ({ peers_online: 0, active_leases: 0 }) };
    },
    invoke: async () => {
      invoked++;
      return { state: 'completed', output: 'unused', model: 'worker-model' };
    }
  }, async base => {
    const goal = 'Validate LocalOrchestrator and PeerLink inference runtime admission.';
    const created = await fetch(base + '/api/tasks', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal })
    });
    const task = (await created.json()).task;
    const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(taskApprovalPayload(task.id, goal))
    });
    assert.equal(approved.status, 200);
    const ran = await fetch(base + '/api/tasks/' + task.id + '/run', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
    });
    assert.equal(ran.status, 503);
    assert.equal((await ran.json()).error, 'peerlink_no_available_workers');
    const snapshot = await (await fetch(base + '/api/tasks')).json();
    assert.equal(snapshot.tasks.find(item => item.id === task.id).state, 'approved');
  });
  assert.equal(invoked, 0);
});

test('LocalOrchestrator executes a Spirit Angelus plan only through its task-bound approval route', async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-angelus-orchestrator-'));
  try {
    const request = {
      workspace,
      ledgerPath: ARTIFACT_ROOT + '/evidence.jsonl',
      sessionPolicy: { entries: [], preferences: { consentGranted: true } },
      capabilities: ['artifact.create'],
      plan: [{
        id: 'approved-artifact',
        type: 'create_artifact',
        path: ARTIFACT_ROOT + '/orchestrator-approved.txt',
        content: 'approved through LocalOrchestrator'
      }]
    };
    const goal = buildApprovalGoal(request);
    await withServer({}, async base => {
      const created = await fetch(base + '/api/tasks', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ goal })
      });
      assert.equal(created.status, 201);
      const task = (await created.json()).task;
      const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(taskApprovalPayload(task.id, goal))
      });
      assert.equal(approved.status, 200);
      const wrongPlan = { ...request, plan: [{ ...request.plan[0], content: 'tampered after approval' }] };
      const denied = await fetch(base + '/api/tasks/' + task.id + '/spirit-angelus-execute', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(wrongPlan)
      });
      assert.equal(denied.status, 403);
      assert.equal(fs.existsSync(path.join(workspace, ARTIFACT_ROOT, 'orchestrator-approved.txt')), false);
      const executed = await fetch(base + '/api/tasks/' + task.id + '/spirit-angelus-execute', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request)
      });
      assert.equal(executed.status, 200, await executed.clone().text());
      const result = await executed.json();
      assert.equal(result.task.state, 'completed');
      assert.equal(result.execution.results[0].status, 'completed');
      assert.equal(fs.readFileSync(path.join(workspace, ARTIFACT_ROOT, 'orchestrator-approved.txt'), 'utf8'), 'approved through LocalOrchestrator');
      const replay = await fetch(base + '/api/tasks/' + task.id + '/spirit-angelus-execute', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request)
      });
      assert.equal(replay.status, 409);
      assert.equal((await replay.json()).error, 'trusted_human_approval_required');
    });
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test('concurrent Spirit Angelus requests cannot execute one approved task twice', async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-angelus-race-'));
  try {
    const request = {
      workspace,
      ledgerPath: ARTIFACT_ROOT + '/race-evidence.jsonl',
      sessionPolicy: { entries: [], preferences: { consentGranted: true } },
      capabilities: ['artifact.create'],
      plan: [{ id: 'race-write', type: 'create_artifact',
        path: ARTIFACT_ROOT + '/race.txt', content: 'one approved execution' }]
    };
    const goal = buildApprovalGoal(request);
    await withServer({}, async base => {
      const created = await fetch(base + '/api/tasks', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ goal })
      });
      const task = (await created.json()).task;
      const approved = await fetch(base + '/api/tasks/' + task.id + '/approve', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(taskApprovalPayload(task.id, goal))
      });
      assert.equal(approved.status, 200);
      const send = () => fetch(base + '/api/tasks/' + task.id + '/spirit-angelus-execute', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request)
      });
      const responses = await Promise.all([send(), send()]);
      assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
      assert.equal(fs.readFileSync(path.join(workspace, ARTIFACT_ROOT, 'race.txt'), 'utf8'), 'one approved execution');
      const snapshot = await (await fetch(base + '/api/tasks')).json();
      assert.equal(snapshot.tasks.find(item => item.id === task.id).state, 'completed');
    });
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});
