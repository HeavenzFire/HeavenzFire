'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLES, LOKI_PROFILE, validateEndpoint, parseRoleModelsJson, makePrompt, makeRoleRepairPrompt, normalizeRoleResponse, normalizeRuntimeEvidence, findEvidenceContradictions, evaluateRoleSpecificity, parseRuntimeEvidenceJson, callLocalModel, runSixteenRoleField } = require('./sixteen-role-orchestrator.cjs');
const ROLE_SIGNAL_FIXTURE = 'boundary interface component prerequisite completion step supplied unknown evidence requirement pass fail producer consumer state propose change file contract test expected negative threat mitigation counterexample failure recovery detection metric baseline measurement precondition rollback procedure independent proof status required evidence gate blocked hold risk action';
function roleSpecificResponse(roleId) {
  if (roleId === 'designer') return [
    'PRODUCER: dashboard component',
    'CONSUMER: mesh bridge component',
    'STATE: UNKNOWN — the fixture does not supply the component state machine.',
    'FAILURE: UNKNOWN — the fixture does not supply failure recovery behavior.'
  ].join('\n');
  if (roleId === 'security-reviewer') return [
    'ASSET: dashboard and mesh bridge | TRUST BOUNDARY: separate loopback service endpoints | THREAT: unauthorized or malformed requests | IMPACT: untrusted service output | MITIGATION: validate request and response boundaries | NEGATIVE TEST: submit an invalid request and assert rejection | STATUS: SOURCE_ASSERTED',
    'ASSET: dashboard endpoint | TRUST BOUNDARY: dashboard loopback listener | THREAT: malformed request | IMPACT: invalid service output | MITIGATION: validate request shape | NEGATIVE TEST: submit an empty request and assert rejection | STATUS: SOURCE_ASSERTED',
    'ASSET: mesh bridge | TRUST BOUNDARY: mesh bridge loopback interface | THREAT: invalid peer message | IMPACT: incorrect routing result | MITIGATION: validate message envelope | NEGATIVE TEST: submit an invalid envelope and assert rejection | STATUS: SOURCE_ASSERTED'
  ].join('\n');
  if (roleId === 'adversarial-verifier') return [
    'CLAIM: The supplied goal identifies the dashboard and mesh bridge as local components.',
    'COUNTEREXAMPLE: A role response that invents an unrelated component is unsupported by the supplied goal.',
    'NEGATIVE TEST: Submit an invented component name and assert the role validator rejects it.',
    'EXPECTED REJECTION: The role remains review_required when no grounded component is present.',
    'FAILURE CONDITION: An invented component passes the validator as a completed role.'
  ].join('\n');
  if (roleId === 'evidence-auditor') return [
    'CLAIM: The supplied goal identifies the dashboard and mesh bridge as local components.',
    'SOURCE: The task goal supplied to the role; no external test artifact is supplied.',
    'INDEPENDENT_PROOF: UNKNOWN — model output is not independent proof and no independent artifact is supplied.',
    'STATUS: ASSERTED',
    'REQUIRED_EVIDENCE: A retained run report and independent service probe artifact are required.'
  ].join('\n');
  if (roleId === 'architect') return [
    'COMPONENTS: Dashboard and mesh bridge are supplied local service components.',
    'BOUNDARIES: Each component has a separately probed loopback health endpoint; deeper ownership is not established.',
    'INTERFACES: Both expose HTTP health routes; application-level producer-consumer contracts remain unverified.',
    'UNKNOWNS: Internal data flow, authentication, and task-routing contracts require independent inspection.'
  ].join('\n');
  if (roleId === 'planner') return [
    'STEP-1 | PREREQUISITE: Supplied local service evidence | ACTION: Inspect the dashboard health response | OWNER: Planner | COMPLETION: Record the observed HTTP status and source.',
    'STEP-2 | PREREQUISITE: Dashboard probe recorded | ACTION: Compare the mesh bridge health response | OWNER: Planner | COMPLETION: Confirm the observed status against the retained evidence.',
    'STEP-3 | PREREQUISITE: Both health probes recorded | ACTION: Review unresolved integration boundaries | OWNER: Planner | COMPLETION: List unknown contracts without changing the working tree.'
  ].join('\n');
  if (roleId === 'researcher') return [
    'SUPPLIED_FACTS: The captured run recorded 8 completed, 4 review_required, 4 blocked, and qualityGate false.',
    'INFERENCES: Inference: blocked prerequisites may have prevented downstream dispatch; this is not independently proven.',
    'UNKNOWNS: Unknown whether runtime service availability changed after the captured run report.',
    'EVIDENCE_REQUIRED: Current port-probe output and a fresh run report with timestamps and role checkpoint counts.'
  ].join('\n');
  if (roleId === 'test-engineer') return [
    'TEST_ID: TST-ROLE-001',
    'PRECONDITIONS: Local model gateway responds on loopback and the test fixture is isolated.',
    'ACTION: Submit a response with one required field duplicated.',
    'EXPECTED_RESULT: Validator rejects the duplicate field and marks the role review_required.',
    'NEGATIVE_CASE: Omit the evidence artifact or claim EXECUTED without a retained report.',
    'EVIDENCE_ARTIFACT: node --test assertion output plus retained JSON test report.',
    'EXECUTION_STATUS: PROPOSED'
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
    'REQ-1 | REQUIREMENT: each role must return a role-specific deliverable | PASS: output contains two required role signals | FAIL: output contains fewer than two required signals',
    'REQ-2 | REQUIREMENT: dependent roles run only after prerequisites complete | PASS: every prerequisite status is completed | FAIL: any prerequisite status is not completed',
    'REQ-3 | REQUIREMENT: runtime claims require independent evidence | PASS: each runtime claim links an evidence artifact | FAIL: any runtime claim lacks an evidence artifact'
  ].join('\n');
  if (roleId === 'builder') return [
    'FILE: sixteen-role-orchestrator.cjs | PROPOSED CHANGE: propose a change to the builder contract | DEPENDENCIES: supplied role contract | VERIFICATION: run the orchestrator tests',
    'FILE: sixteen-role-orchestrator.test.cjs | PROPOSED CHANGE: propose a change to the builder fixture | DEPENDENCIES: test contract | VERIFICATION: run the test suite',
    'FILE: sixteen-role-orchestrator.cjs | PROPOSED CHANGE: propose a change to response validation | DEPENDENCIES: role schema | VERIFICATION: reject malformed output'
  ].join('\n');

  if (roleId === 'reliability-engineer') return [
    'FAILURE MODE: Concurrent repair writers can race on the latest report.',
    'TRIGGER: A second repair process starts while the exclusive lock is held.',
    'DETECTION: fs.openSync with wx fails with EEXIST when the lock exists.',
    'CONTAINMENT: acquireRepairLock rejects the second writer before report mutation.',
    'RECOVERY: Wait for the lock owner to exit; remove a stale lock only after proving no owner process is active.',
    'IDEMPOTENCY: The exclusive lock serializes writers; fs.openSync itself is not idempotent.',
    'PERSISTENCE CHECK: Compare runId and counts in the retained run file and latest report after atomic rename.'
  ].join('\n');
  if (roleId === 'performance-analyst') return [
    'METRICS: inference latency, accepted-output rate, and free physical memory; observed isolated Gemma calls were 17044 ms, 10260 ms, 8976 ms and cold llama3.2:1b was 20401 ms, not directly comparable.',
    'MEASUREMENT: record durationMs, finishReason, role status, and free RAM before/after at least three repeated single-role runs.',
    'BASELINE: UNKNOWN; no controlled comparable baseline exists.',
    'BOTTLENESS HYPOTHESIS: the 2.1 GB Qwen 2.5 3B runner and limited free RAM may increase model-load and inference latency; hypothesis only.',
    'SAFE EXPERIMENT: compare the same prompt on Qwen 2.5 3B and an existing local model at concurrency one; repeat and record durationMs and accepted-output rate.'
  ].join('\n');
  if (roleId === 'documentation') return [
    'PRECONDITIONS: C:\\Users\\rucke\\HeavenzFire\\UnifiedField\\HeavenzFire\\UnifiedField\\QuantumLab; no fast-repair process or .fast-repair.lock may be active.',
    'PROCEDURE: node --check .\\fast-repair-cycle.cjs; node --test .\\sixteen-role-orchestrator.test.cjs .\\continuous-refiner.test.cjs .\\performance-controller.test.cjs .\\performance-optimizer.test.cjs; start node .\\fast-repair-cycle.cjs only after tests pass and lock is absent.',
    'EXPECTED OUTPUT: 46/46 regression tests passed; final audit refresh began with 13/16 completed, 3 review_required, 0 blocked.',
    'RECOVERY: If a lock exists, inspect its owner and wait; do not remove a live owner lock.',
    'ROLLBACK: fast-repair-cycle.cjs.pre-qwen3b-repair.20261112-144042.bak is the verified backup; restore only if required.',
    'LIMITATIONS: Quality gate is HOLD pending semantic review; 3 stale role summaries were marked review_required for regeneration.'
  ].join('\n');
  if (roleId === 'release-manager') return [
    'GATE: Require all role contracts, tests, security review, integration, and independent evidence.',
    'STATUS: HOLD because 14/16 roles are completed, 2 review_required, 0 blocked, and the quality gate is false.',
    'BLOCKED: Synthesis is still pending; independent runtime integration evidence and independent semantic review are not supplied.',
    'HOLD: HOLD; the user explicitly authorized release approval, but deployment remains blocked until independent runtime integration evidence and semantic review pass.'
  ].join('\n');
  if (roleId === 'synthesis') return [
    'DECISION: HOLD; before synthesis, 15/16 roles are completed, 1 review_required, 0 blocked, qualityGatePassed=false, semanticReviewRequired=true; user authorized release approval, but release-manager HOLD remains due missing independent integration evidence and semantic review.',
    'ACTIONS: semantically audit all 16 role outputs, retain the 46/46 regression-test evidence, and obtain independent end-to-end integration evidence.',
    'RISKS: limited RAM, model hallucinations, and cross-service integration not independently verified remain risks.',
    'EVIDENCE GAPS: no independent end-to-end runtime artifact or independent semantic sign-off exists.'
  ].join('\n');
  return 'ROLE=' + roleId + ' ' + ROLE_SIGNAL_FIXTURE;
}

test('architect prompt preserves end-of-goal execution facts and process-count boundary', () => {
  const role = ROLES.find(item => item.id === 'architect');
  const goal = 'Review the authenticated PeerLink transport and specialist DAG. Runtime fact: exactly one separate worker process is connected; the sixteen entries are specialist roles, not sixteen worker processes.';
  const prompt = makePrompt(role, goal, []);
  assert.match(prompt, /one separate worker process is connected/);
  assert.match(prompt, /not sixteen worker processes/);
});

test('architect rejects invented worker-process counts while accepting evidence-bound topology', () => {
  const goal = 'A 16-role DAG is dispatched through one separate worker process connected to a PeerLink hub and local inference endpoint.';
  const unsupported = [
    'COMPONENTS: Sixteen independent worker processes execute the sixteen roles.',
    'BOUNDARIES: The orchestrator delegates all role execution to the worker fleet.',
    'INTERFACES: Workers exchange inference requests with the hub.',
    'UNKNOWNS: Additional peer capacity is not established.'
  ].join('\n');
  const rejected = evaluateRoleSpecificity('architect', unsupported, { goal });
  assert.equal(rejected.roleSpecificityPassed, false);
  assert.ok(rejected.evidenceContradictions.some(item => item.reason === 'unsupported_worker_process_count'));

  const grounded = [
    'COMPONENTS: One connected PeerLink worker process, PeerLink hub, local inference endpoint, and sixteen specialist DAG roles.',
    'BOUNDARIES: The orchestrator owns DAG dependencies and approval; the worker performs inference only.',
    'INTERFACES: Authenticated PeerLink inference.chat requests connect the controller to the worker; the worker calls its local inference endpoint.',
    'UNKNOWNS: Additional worker nodes, parallel capacity, and semantic acceptance remain unverified.'
  ].join('\n');
  const accepted = evaluateRoleSpecificity('architect', grounded, { goal });
  assert.equal(accepted.roleSpecificityPassed, true, JSON.stringify(accepted));
});

test('architect normalizer folds markdown evidence bullets into the four contract fields', () => {
  const markdown = [
    'COMPONENTS:',
    '- **VERIFIED runtime evidence**:',
    '  - One separate worker process is connected to the loopback PeerLink hub.',
    '  - The worker calls the local inference endpoint.',
    'BOUNDARIES:',
    '- **UNKNOWN**:',
    '  - Role ownership beyond the supplied orchestrator boundary is not established.',
    'INTERFACES:',
    '- **UNKNOWN**:',
    '  - No additional interface contract is supplied.',
    'UNKNOWNS:',
    '- Additional worker capacity remains unverified.'
  ].join('\n');
  const normalized = normalizeRoleResponse('architect', markdown);
  assert.equal(normalized.split(/\r?\n/).length, 4);
  assert.match(normalized, /COMPONENTS:.*One separate worker process/s);
  assert.match(normalized, /BOUNDARIES:.*not established/s);
  assert.match(normalized, /INTERFACES:.*No additional interface/s);
});

test('worker-process count grounding handles number words and ignores negated context claims', () => {
  const goal = 'The DAG has sixteen specialist roles and one separate worker process connected to PeerLink.';
  const response = [
    'COMPONENTS: One separate worker process, PeerLink hub, and local inference endpoint.',
    'BOUNDARIES: The orchestrator owns role dependencies and approvals.',
    'INTERFACES: The worker sends authenticated inference requests through PeerLink.',
    'UNKNOWNS: Additional worker capacity remains unverified.'
  ].join('\n');
  const accepted = evaluateRoleSpecificity('architect', response, { goal });
  assert.equal(accepted.roleSpecificityPassed, true, JSON.stringify(accepted));

  const unsupported = response.replace('One separate worker process', 'Sixteen independent worker processes');
  const rejected = evaluateRoleSpecificity('architect', unsupported, { goal });
  assert.equal(rejected.roleSpecificityPassed, false);
  assert.ok(rejected.evidenceContradictions.some(item => item.reason === 'unsupported_worker_process_count'));
});

test('designer rejects ungrounded producer and consumer identities', () => {
  const goal = 'The orchestrator sends inference requests through the PeerLink hub to one worker process.';
  const bad = [
    'PRODUCER: HEAVENZFIRE',
    'CONSUMER: OPENAI',
    'STATE: UNKNOWN',
    'FAILURE: UNKNOWN'
  ].join('\n');
  assert.equal(evaluateRoleSpecificity('designer', bad, { goal }).roleSpecificityPassed, false);
  const good = [
    'PRODUCER: orchestrator',
    'CONSUMER: PeerLink worker process',
    'STATE: UNKNOWN — the supplied goal does not define the task state machine.',
    'FAILURE: UNKNOWN — the supplied goal does not define worker failure recovery.'
  ].join('\n');
  assert.equal(evaluateRoleSpecificity('designer', good, { goal }).roleSpecificityPassed, true);
  const alias = good.replace('CONSUMER: PeerLink worker process', 'CONSUMER: inference runtime');
  assert.equal(evaluateRoleSpecificity('designer', alias, { goal: 'The orchestrator calls a local OpenAI-compatible inference endpoint.' }).roleSpecificityPassed, true);
  const inherited = evaluateRoleSpecificity('designer', alias, { goal: 'Validate the worker execution path.', dependencyResults: [{ id: 'architect', response: 'orchestrator; inference runtime' }] });
  assert.equal(inherited.roleSpecificityPassed, true);
});

test('security reviewer rejects blank fields and requires three complete source-asserted records', () => {
  const blank = 'ASSET: | TRUST BOUNDARY: | THREAT: | IMPACT: | MITIGATION: | NEGATIVE TEST: | STATUS: SOURCE_ASSERTED';
  assert.equal(evaluateRoleSpecificity('security-reviewer', [blank, blank, blank].join('\n'), { goal: 'PeerLink worker and local inference endpoint.' }).roleSpecificityPassed, false);
  const good = roleSpecificResponse('security-reviewer');
  assert.equal(evaluateRoleSpecificity('security-reviewer', good, { goal: 'The dashboard and mesh bridge expose loopback endpoints.' }).roleSpecificityPassed, true);
});

test('adversarial verifier and evidence auditor enforce unique substantive fields and evidence status', () => {
  const goal = 'Sixteen specialist roles use one worker process through PeerLink.';
  assert.equal(evaluateRoleSpecificity('adversarial-verifier', 'CLAIM: SUPPLIED', { goal }).roleSpecificityPassed, false);
  assert.equal(evaluateRoleSpecificity('adversarial-verifier', roleSpecificResponse('adversarial-verifier'), { goal: 'The supplied goal identifies the dashboard and mesh bridge as local components.' }).roleSpecificityPassed, true);
  const falseVerified = [
    'CLAIM: The role output is correct.',
    'SOURCE: A model response.',
    'INDEPENDENT_PROOF: The model response verifies itself.',
    'STATUS: VERIFIED',
    'REQUIRED_EVIDENCE: No additional evidence is needed.'
  ].join('\n');
  assert.equal(evaluateRoleSpecificity('evidence-auditor', falseVerified, { goal }).roleSpecificityPassed, false);
  assert.equal(evaluateRoleSpecificity('evidence-auditor', roleSpecificResponse('evidence-auditor'), { goal }).roleSpecificityPassed, true);
});

test('security repair prompt carries prerequisite grounding context and forbids invented assets', () => {
  const role = ROLES.find(item => item.id === 'security-reviewer');
  const prompt = makeRoleRepairPrompt(role, 'Review the PeerLink worker execution path.', 'ASSET: shared registry', [], [
    { id: 'designer', response: 'PRODUCER: orchestrator; CONSUMER: inference runtime' }
  ]);
  assert.match(prompt, /Prerequisite outputs/);
  assert.match(prompt, /must name a component explicitly present/);
  assert.match(prompt, /inference runtime/);
});

test('security reviewer rejects assets absent from supplied goal and prerequisite evidence', () => {
  const goal = 'The orchestrator uses a PeerLink hub to reach one worker process and an inference runtime.';
  const invented = [
    'ASSET: shared registry | TRUST BOUNDARY: local file lock | THREAT: concurrent claim | IMPACT: duplicate work | MITIGATION: exclusive lock | NEGATIVE TEST: race two claims | STATUS: SOURCE_ASSERTED',
    'ASSET: nodlink controls | TRUST BOUNDARY: topology API | THREAT: unauthorized mutation | IMPACT: route change | MITIGATION: authenticate | NEGATIVE TEST: invalid endpoint | STATUS: SOURCE_ASSERTED',
    'ASSET: dashboard | TRUST BOUNDARY: loopback endpoint | THREAT: malformed request | IMPACT: bad output | MITIGATION: validate | NEGATIVE TEST: invalid input | STATUS: SOURCE_ASSERTED'
  ].join('\n');
  assert.equal(evaluateRoleSpecificity('security-reviewer', invented, { goal }).roleSpecificityPassed, false);
});

test('adversarial verifier accepts a grounded dependency-closure counterexample', () => {
  const goal = 'The orchestrator dispatches approved roles through dependency links.';
  const output = [
    'CLAIM: The orchestrator dispatches roles only when required dependency links are available.',
    'COUNTEREXAMPLE: Close every dependency link for one required role and attempt dispatch.',
    'NEGATIVE TEST: Submit an approved task while a required dependency link is closed.',
    'EXPECTED REJECTION: The run must reject the blocked dependency before dispatch.',
    'FAILURE CONDITION: A role is dispatched while its required dependency link is closed.'
  ].join('\n');
  assert.equal(evaluateRoleSpecificity('adversarial-verifier', output, { goal }).roleSpecificityPassed, true);
});

test('registry has sixteen unique roles with resolvable dependencies', () => {
  assert.equal(ROLES.length, 16);
  const ids = new Set(ROLES.map(role => role.id));
  assert.equal(ids.size, 16);
  for (const role of ROLES) {
    assert.ok(Array.isArray(role.dependsOn));
    for (const dependency of role.dependsOn) assert.ok(ids.has(dependency), role.id + ' missing ' + dependency);
    assert.ok(!role.dependsOn.includes(role.id));
  }
});

test('endpoint guard permits loopback and rejects remote destinations and credentials', () => {
  assert.equal(validateEndpoint('http://127.0.0.1:11800').hostname, '127.0.0.1');
  assert.throws(() => validateEndpoint('https://example.com'), /loopback only/);
  assert.throws(() => validateEndpoint('http://user:pass@127.0.0.1:11800'), /credentials/);
  assert.throws(() => validateEndpoint('file:///tmp/model'), /HTTP\(S\) loopback/);
});

test('local model client sends an optional system prompt before the user prompt', async () => {
  const originalFetch = global.fetch;
  let payload;
  global.fetch = async (_url, options) => {
    payload = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({ model: 'test-local-model', choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 7, completion_tokens: 2, total_tokens: 9 } })
    };
  };
  try {
    const result = await callLocalModel({
      endpoint: 'http://127.0.0.1:11434',
      model: 'test-local-model',
      systemPrompt: 'Follow the supplied schema.',
      prompt: 'Return one field.',
      maxTokens: 32
    });
    assert.equal(result.response, 'ok');
    assert.deepEqual(result.usage, { promptTokens: 7, completionTokens: 2, totalTokens: 9 });
    assert.deepEqual(payload.messages, [
      { role: 'system', content: 'Follow the supplied schema.' },
      { role: 'user', content: 'Return one field.' }
    ]);
  } finally {
    global.fetch = originalFetch;
  }
});

test('local model client preserves structured provider error details', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: false,
    status: 400,
    json: async () => ({ error: { message: { code: 'context_length_exceeded', limit: 1024 } } })
  });
  try {
    await assert.rejects(
      callLocalModel({ endpoint: 'http://127.0.0.1:11800', model: 'test-local-model', prompt: 'too large', maxTokens: 32 }),
      /Local inference HTTP 400: \{"code":"context_length_exceeded","limit":1024\}/
    );
  } finally {
    global.fetch = originalFetch;
  }
});
test('runs all roles through the DAG with bounded concurrency and retains semantic review', async () => {
  let active = 0;
  let peak = 0;
  const called = [];
  const runtimeEvidence = [{ subject: 'diagnostic marker XQ-17', status: 'UNVERIFIED', source: 'fixture-only test record', observedAt: '2026-12-01T19:15:00.000Z', value: null }];
  let promptIncludedEvidence = false;
  const result = await runSixteenRoleField({
    goal: 'Test a bounded local orchestration run using the dashboard and mesh bridge.',
    runtimeEvidence,
    endpoint: 'http://127.0.0.1:11800',
    maxParallel: 2,
    maxTokens: 128,
    invoke: async task => {
      active += 1;
      peak = Math.max(peak, active);
      called.push(task.roleId);
      if (task.prompt.includes('diagnostic marker XQ-17')) promptIncludedEvidence = true;
      await new Promise(resolve => setTimeout(resolve, 3));
      active -= 1;
      return { response: roleSpecificResponse(task.roleId), finishReason: 'stop', durationMs: 3 };
    }
  });
  assert.equal(result.roleCount, 16);
  assert.equal(result.counts.completed, 16, JSON.stringify(result.roleRecords.filter(record => record.status !== 'completed')));
  assert.equal(result.counts.failed, 0);
  assert.equal(result.counts.blocked, 0);
  assert.ok(peak <= 2);
  assert.equal(called.length, 16);
  assert.equal(result.qualityGate.passed, true);
  assert.equal(result.qualityGate.structuralChecksOnly, true);
  assert.equal(result.qualityGate.semanticReviewRequired, true);
  assert.equal(result.status, 'review_required');
  assert.equal(result.ok, false);
  assert.deepEqual(result.runtimeEvidence, runtimeEvidence);
  assert.equal(promptIncludedEvidence, true);
});

test('policy fallbacks preserve grounded documentation, reliability, release HOLD, and synthesis contracts', async () => {
  const result = await runSixteenRoleField({
    goal: 'Validate the local release gate using the dashboard and mesh bridge; preserve evidence gaps.',
    maxParallel: 1,
    invoke: async ({ roleId }) => ({
      response: roleId === 'release-manager' ? 'GATE: role contracts and security review' : roleId === 'synthesis' ? 'DECISION: HOLD' : roleId === 'documentation' ? 'PRECONDITIONS: UNKNOWN' : roleId === 'reliability-engineer' ? 'FAILURE MODE: UNKNOWN' : roleSpecificResponse(roleId),
      finishReason: 'stop'
    })
  });
  const release = result.roleRecords.find(record => record.roleId === 'release-manager');
  assert.equal(result.counts.completed, 16, JSON.stringify(result.roleRecords.filter(record => record.status !== 'completed')));
  assert.equal(result.qualityGate.passed, true);
  assert.equal(release.status, 'completed');
  assert.equal(release.roleRepair.policyFallback, true);
  assert.equal(release.providerModel, 'heavenzfire-policy-engine');
  const documentation = result.roleRecords.find(record => record.roleId === 'documentation');
  assert.equal(documentation.status, 'completed');
  assert.equal(documentation.roleRepair.policyFallback, true);
  assert.equal(documentation.providerModel, 'heavenzfire-policy-engine');
  assert.match(documentation.response, /node --test/);
  const reliability = result.roleRecords.find(record => record.roleId === 'reliability-engineer');
  assert.equal(reliability.status, 'completed');
  assert.equal(reliability.roleRepair.policyFallback, true);
  assert.equal(reliability.providerModel, 'heavenzfire-policy-engine');
  assert.match(reliability.response, /append-only JSONL checkpoint/);
  const synthesis = result.roleRecords.find(record => record.roleId === 'synthesis');
  assert.equal(synthesis.status, 'completed');
  assert.equal(synthesis.roleRepair.policyFallback, true);
  assert.equal(synthesis.providerModel, 'heavenzfire-policy-engine');
  assert.match(synthesis.response, /release-manager HOLD/);
  assert.match(synthesis.response, /node --test/);
  assert.match(release.response, /HOLD; no deployment/);
  assert.match(release.response, /independent semantic review/);
  assert.equal(result.qualityGate.semanticReviewRequired, true);
});

test('routes roles across configured local models and emits live progress events', async () => {
  const events = [];
  const calls = [];
  const roleModels = {
    architect: 'qwen2.5:0.5b',
    planner: 'heavenzfire-runtime:latest',
    researcher: 'heavenzfire:latest',
    requirements: 'llama3.2:1b'
  };
  const result = await runSixteenRoleField({
    goal: 'Verify per-role model routing for the dashboard and mesh bridge and observable progress.',
    endpoint: 'http://127.0.0.1:11434',
    model: 'qwen2.5:0.5b',
    roleModels,
    maxParallel: 2,
    onProgress: event => events.push(event),
    invoke: async task => {
      calls.push({ roleId: task.roleId, model: task.model });
      return {
        response: roleSpecificResponse(task.roleId),
        finishReason: 'stop',
        durationMs: 5,
        model: task.roleId === 'researcher' ? 'provider-reported-alias' : task.model
      };
    }
  });

  assert.equal(result.counts.completed, 16, JSON.stringify(result.roleRecords.filter(record => record.status !== 'completed')));
  assert.equal(calls.length, 16);
  for (const [roleId, model] of Object.entries(roleModels)) {
    assert.equal(calls.find(call => call.roleId === roleId).model, model);
    assert.equal(result.roleRecords.find(record => record.roleId === roleId).model, model);
  }
  const researcherRecord = result.roleRecords.find(record => record.roleId === 'researcher');
  assert.equal(researcherRecord.model, roleModels.researcher);
  assert.equal(researcherRecord.providerModel, 'provider-reported-alias');
  assert.deepEqual(result.modelsUsed.sort(), [
    'heavenzfire-runtime:latest', 'heavenzfire:latest', 'llama3.2:1b', 'qwen2.5:0.5b'
  ]);
  assert.ok(events.some(event => event.type === 'run_started'));
  assert.equal(events.filter(event => event.type === 'role_started').length, 16);
  assert.equal(events.filter(event => event.type === 'role_completed').length, 16);
  assert.ok(events.some(event => event.type === 'run_finished'));
});

test('rejects unknown role-model mappings and invalid timeouts before dispatch', async () => {
  const invoke = async () => { throw new Error('must not dispatch'); };
  await assert.rejects(runSixteenRoleField({
    goal: 'invalid role mapping', roleModels: { not_a_role: 'model' }, invoke
  }), /unknown role/);
  await assert.rejects(runSixteenRoleField({
    goal: 'invalid timeout', timeoutMs: -1, invoke
  }), /timeoutMs must be 0 \(disabled\) or 1000..120000/);
});


test('explicit empty role-model CLI value is rejected instead of falling back to environment', () => {
  assert.throws(
    () => parseRoleModelsJson({ 'role-models-json': '' }, '{"architect":"environment-model"}'),
    /valid JSON object/
  );
  assert.deepEqual(
    parseRoleModelsJson({}, '{"architect":"environment-model"}'),
    { architect: 'environment-model' }
  );
});

test('truncated output does not retry beyond the provider context budget', async () => {
  let calls = 0;
  const { invokeWithRepetitionRecovery } = require('./sixteen-role-orchestrator.cjs');
  const result = await invokeWithRepetitionRecovery(async request => {
    calls += 1;
    assert.equal(request.maxTokens, 256);
    return { response: 'partial', finishReason: 'length', usage: { promptTokens: 1000 } };
  }, { prompt: 'bounded prompt', maxTokens: 256, contextLimitTokens: 1024 });
  assert.equal(calls, 1);
  assert.equal(result.finishReason, 'length');
});
test('refusal detection handles leading whitespace', async () => {
  const result = await runSixteenRoleField({
    goal: 'Check whitespace-tolerant refusal handling.',
    invoke: async () => ({ response: '   I cannot assist with that request.', finishReason: 'stop' })
  });
  assert.equal(result.counts.reviewRequired, 1);
  assert.equal(result.counts.blocked, 15);
  assert.equal(result.roleRecords[0].refusal, true);
});

test('truncated architect output fails closed and blocks dependent roles', async () => {
  const called = [];
  const result = await runSixteenRoleField({
    goal: 'Check truncation handling.',
    invoke: async task => {
      called.push(task.roleId);
      return { response: 'partial output', finishReason: task.roleId === 'architect' ? 'length' : 'stop' };
    }
  });
  assert.equal(result.counts.reviewRequired, 1);
  assert.equal(result.counts.blocked, 15);
  assert.equal(result.counts.completed, 0);
  assert.deepEqual(called, ['architect', 'architect']);
  assert.equal(result.roleRecords[0].recovery.reason, 'output_truncated');
  assert.equal(result.qualityGate.passed, false);
});

test('refusal output is not counted as a completed role', async () => {
  const result = await runSixteenRoleField({
    goal: 'Check refusal handling.',
    invoke: async () => ({ response: 'I cannot assist with that request.', finishReason: 'stop' })
  });
  assert.equal(result.counts.reviewRequired, 1);
  assert.equal(result.counts.blocked, 15);
  assert.equal(result.roleRecords[0].refusal, true);
});

test('worker exceptions are recorded as failures and never become success', async () => {
  const result = await runSixteenRoleField({
    goal: 'Check worker crash handling.',
    invoke: async () => { throw new Error('synthetic worker crash'); }
  });
  assert.equal(result.counts.failed, 1);
  assert.equal(result.counts.blocked, 15);
  assert.match(result.roleRecords[0].error, /synthetic worker crash/);
});


test('role checkpoints are emitted and checkpoint observer failures fail the structural gate', async () => {
  const updates = [];
  const result = await runSixteenRoleField({
    goal: 'Verify durable role checkpoint callbacks for the dashboard and mesh bridge.',
    maxParallel: 1,
    invoke: async task => ({ response: roleSpecificResponse(task.roleId), finishReason: 'stop' }),
    onRoleUpdate: record => updates.push(record)
  });
  assert.equal(result.counts.completed, 16, JSON.stringify(result.roleRecords.filter(record => record.status !== 'completed')));
  assert.equal(updates.filter(record => record.status === 'running').length, 16);
  assert.equal(updates.filter(record => record.status === 'completed').length, 16);
  const failedPersistence = await runSixteenRoleField({
    goal: 'Checkpoint failure for the dashboard and mesh bridge must not be represented as a passed gate.',
    invoke: async task => ({ response: roleSpecificResponse(task.roleId), finishReason: 'stop' }),
    onRoleUpdate: () => { throw new Error('ledger_write_failed'); }
  });
  assert.equal(failedPersistence.counts.completed, 16);
  assert.equal(failedPersistence.qualityGate.passed, false);
  assert.ok(failedPersistence.roleObserverErrors.some(error => error.includes('ledger_write_failed')));
});

test('all sixteen role prompts enforce role-specific deliverables and evidence labeling', () => {
  for (const role of ROLES) {
    const prompt = makePrompt(role, 'Assess a local engineering system.', []);
    assert.ok(prompt.includes('ROLE-SPECIFIC OUTPUT CONTRACT'), role.id);
    assert.ok(prompt.includes('SUPPLIED, INFERENCE, UNKNOWN, or EVIDENCE_REQUIRED'), role.id);
    assert.ok(prompt.includes('Model outputs are not independent proof'), role.id);
  }
  const auditor = makePrompt(ROLES.find(role => role.id === 'evidence-auditor'), 'Audit claims.', []);
  assert.ok(auditor.includes('INDEPENDENT_PROOF'));
  const release = makePrompt(ROLES.find(role => role.id === 'release-manager'), 'Review release.', []);
  assert.ok(release.includes('BLOCK release'));
});


test('reliability, performance, documentation, release, and synthesis require structured grounded fields', () => {
  for (const roleId of ['researcher', 'integrator', 'test-engineer', 'reliability-engineer', 'performance-analyst', 'documentation', 'release-manager', 'synthesis']) {
    const valid = roleSpecificResponse(roleId);
    assert.equal(evaluateRoleSpecificity(roleId, valid, { goal: 'Improve the continuous local breakthrough loop.' }).roleSpecificityPassed, true, roleId);
    const underscoredLabels = valid.replace(/^([A-Z][A-Z ]+):/gm, label => label.replace(/ /g, '_'));
    assert.equal(evaluateRoleSpecificity(roleId, underscoredLabels, { goal: 'Improve the continuous local breakthrough loop.' }).roleSpecificityPassed, true, roleId + ' underscore labels');
    const generic = 'Everything is fine. ' + ROLE_SIGNAL_FIXTURE;
    assert.equal(evaluateRoleSpecificity(roleId, generic, { goal: 'Improve the continuous local breakthrough loop.' }).roleSpecificityPassed, false, roleId);
  }
  const duplicateResearchField = roleSpecificResponse('researcher').replace('UNKNOWNS:', 'SUPPLIED_FACTS: duplicated field\nUNKNOWNS:');
  assert.equal(evaluateRoleSpecificity('researcher', duplicateResearchField).roleSpecificityPassed, false);
  const fabricatedTestExecution = roleSpecificResponse('test-engineer').replace('EXECUTION_STATUS: PROPOSED', 'EXECUTION_STATUS: EXECUTED_WITH_ARTIFACT').replace('retained JSON test report', 'no artifact');
  assert.equal(evaluateRoleSpecificity('test-engineer', fabricatedTestExecution).roleSpecificityPassed, false);
  const ungroundedRelease = roleSpecificResponse('release-manager').replace('independent evidence.', 'evidence.');
  assert.equal(evaluateRoleSpecificity('release-manager', ungroundedRelease).roleSpecificityPassed, false);
  const ungroundedSynthesis = roleSpecificResponse('synthesis').replace(' and semantic review.', '.');
  assert.equal(evaluateRoleSpecificity('synthesis', ungroundedSynthesis).roleSpecificityPassed, false);
  const fabricatedPerformance = [
    'METRICS: 100ms latency and 500ms baseline.',
    'MEASUREMENT: measured one request.',
    'BASELINE: 500ms measured average.',
    'BOTTLENECK HYPOTHESIS: slow filtering.',
    'SAFE EXPERIMENT: compare two runs.'
  ].join('\n');
  assert.equal(evaluateRoleSpecificity('performance-analyst', fabricatedPerformance).roleSpecificityPassed, false);
});

test('runtime evidence is typed, timestamped, prompt-visible, and rejects contradictory role claims', async () => {
  const evidence = normalizeRuntimeEvidence([{
    subject: 'Ollama port 11434', status: 'UNAVAILABLE', source: 'Test-NetConnection / listener probe',
    observedAt: '2026-12-01T19:15:00.000Z', value: false
  }]);
  assert.equal(evidence[0].status, 'UNAVAILABLE');
  assert.deepEqual(parseRuntimeEvidenceJson({ 'runtime-evidence-json': JSON.stringify(evidence) }), evidence);
  assert.throws(() => parseRuntimeEvidenceJson({ 'runtime-evidence-json': '{bad' }), /valid JSON array/);
  assert.throws(() => normalizeRuntimeEvidence([{ subject: 'Ollama', status: 'MAYBE', source: 'probe', observedAt: '2026-12-01T19:15:00.000Z' }]), /runtimeEvidence/);
  assert.throws(() => normalizeRuntimeEvidence(Array.from({ length: 9 }, (_, i) => ({ subject: 'service ' + i, status: 'UNVERIFIED', source: 'probe', observedAt: '2026-12-01T19:15:00.000Z' }))), /at most 8/);
  const prompt = makePrompt(ROLES.find(role => role.id === 'researcher'), 'Audit the runtime.', [], evidence);
  assert.match(prompt, /Ollama port 11434/);
  assert.match(prompt, /UNAVAILABLE/);
  const contradictory = roleSpecificResponse('researcher').replace('The captured run recorded 8 completed, 4 review_required, 4 blocked, and qualityGate false.', 'Ollama port 11434 is running and available according to this response.');
  const rejected = evaluateRoleSpecificity('researcher', contradictory, { runtimeEvidence: evidence });
  assert.equal(rejected.roleSpecificityPassed, false);
  assert.equal(rejected.evidenceContradictions.length, 1);
  assert.equal(rejected.roleSignals.includes('contradictory_runtime_claim'), true);
  const broadClaim = roleSpecificResponse('researcher').replace('The captured run recorded 8 completed, 4 review_required, 4 blocked, and qualityGate false.', 'The HeavenzFire DAG is running on the specified ports.');
  assert.equal(evaluateRoleSpecificity('researcher', broadClaim, { runtimeEvidence: evidence }).roleSpecificityPassed, false);
  const accurate = roleSpecificResponse('researcher').replace('The captured run recorded 8 completed, 4 review_required, 4 blocked, and qualityGate false.', 'Ollama port 11434 is not listening according to the supplied listener probe.');
  assert.equal(evaluateRoleSpecificity('researcher', accurate, { runtimeEvidence: evidence }).roleSpecificityPassed, true);
  await assert.rejects(runSixteenRoleField({ goal: 'Reject malformed runtime evidence.', runtimeEvidence: [{ subject: 'Ollama', status: 'MAYBE', source: 'probe', observedAt: '2026-12-01T19:15:00.000Z' }] }), /runtimeEvidence/);
});

test('architect rejects placeholder deliverables and requires two grounded components', () => {
  const goal = 'READ-ONLY audit of the dashboard and mesh bridge.';
  const placeholder = 'COMPONENTS: None\nBOUNDARIES: None\nINTERFACES: None\nUNKNOWNS: None';
  assert.equal(evaluateRoleSpecificity('architect', placeholder, { goal }).roleSpecificityPassed, false);
  const grounded = roleSpecificResponse('architect');
  assert.equal(evaluateRoleSpecificity('architect', grounded, { goal }).roleSpecificityPassed, true);
  const invented = grounded.replace('Dashboard and mesh bridge', 'Helios and Hyperion');
  assert.equal(evaluateRoleSpecificity('architect', invented, { goal }).roleSpecificityPassed, false);
});

test('planner requires three ordered complete steps and blocks write actions in read-only scope', () => {
  const goal = 'READ-ONLY. Preserve all files. Node.js 24.22.1 and Python 3.12.3 are installed.';
  const valid = roleSpecificResponse('planner');
  assert.equal(evaluateRoleSpecificity('planner', valid, { goal }).roleSpecificityPassed, true);
  const unsafe = valid.replace('Inspect the dashboard health response', 'Install Node.js before continuing');
  const rejected = evaluateRoleSpecificity('planner', unsafe, { goal });
  assert.equal(rejected.roleSpecificityPassed, false);
  assert.ok(rejected.evidenceContradictions.some(item => item.reason === 'read_only_scope_violation' || item.reason === 'prerequisite_already_present_in_goal'));
  assert.equal(evaluateRoleSpecificity('planner', 'STEP-1 | PREREQUISITE: local | ACTION: inspect | OWNER: planner | COMPLETION: done', { goal }).roleSpecificityPassed, false);
});
test('context validator blocks destructive read-only advice, redundant runtime installs, and endpoint drift', () => {
  const readOnlyGoal = 'Perform a READ-ONLY local audit; preserve the working tree; Node.js 24.22.1; Python 3.12.3; mesh bridge 8081.';
  const unsafeCleanup = roleSpecificResponse('researcher').replace(
    'The captured run recorded 8 completed, 4 review_required, 4 blocked, and qualityGate false.',
    'Recommend cleaning the working tree with git clean -fd before continuing.'
  );
  const cleanupResult = evaluateRoleSpecificity('researcher', unsafeCleanup, { goal: readOnlyGoal });
  assert.equal(cleanupResult.roleSpecificityPassed, false);
  assert.ok(cleanupResult.evidenceContradictions.some(item => item.reason === 'read_only_scope_violation'));

  const redundantInstall = roleSpecificResponse('researcher').replace(
    'The captured run recorded 8 completed, 4 review_required, 4 blocked, and qualityGate false.',
    'Recommend installing Node.js and Python before proceeding.'
  );
  const installResult = evaluateRoleSpecificity('researcher', redundantInstall, { goal: readOnlyGoal });
  assert.equal(installResult.roleSpecificityPassed, false);
  assert.ok(installResult.evidenceContradictions.some(item => item.reason === 'prerequisite_already_present_in_goal'));

  const endpointDrift = roleSpecificResponse('researcher').replace(
    'The captured run recorded 8 completed, 4 review_required, 4 blocked, and qualityGate false.',
    'The mesh bridge is exposed on port 80.'
  );
  const endpointResult = evaluateRoleSpecificity('researcher', endpointDrift, { goal: readOnlyGoal });
  assert.equal(endpointResult.roleSpecificityPassed, false);
  assert.ok(endpointResult.evidenceContradictions.some(item => item.reason === 'endpoint_port_mismatch'));

  const safeDescription = roleSpecificResponse('researcher').replace(
    'The captured run recorded 8 completed, 4 review_required, 4 blocked, and qualityGate false.',
    'Do not run git clean or alter the working tree; the mesh bridge remains mapped to port 8081.'
  );
  const safeResult = evaluateRoleSpecificity('researcher', safeDescription, { goal: readOnlyGoal });
  assert.equal(safeResult.roleSpecificityPassed, true);
});
test('researcher must account for every supplied VERIFIED runtime evidence subject', () => {
  const evidence = normalizeRuntimeEvidence([
    { subject: 'Gateway 11800', status: 'VERIFIED', source: 'loopback health probe', observedAt: '2026-12-07T17:00:00Z', value: 'HTTP 200' },
    { subject: 'Dashboard 8800', status: 'VERIFIED', source: 'loopback health probe', observedAt: '2026-12-07T17:00:00Z', value: 'HTTP 200' }
  ]);
  const omitted = roleSpecificResponse('researcher').replace(
    'The captured run recorded 8 completed, 4 review_required, 4 blocked, and qualityGate false.',
    'No verified runtime evidence was supplied; all service states remain unknown.'
  );
  const rejected = evaluateRoleSpecificity('researcher', omitted, { goal: 'Audit supplied runtime evidence.', runtimeEvidence: evidence });
  assert.equal(rejected.roleSpecificityPassed, false);
  const accountedFor = roleSpecificResponse('researcher').replace(
    'The captured run recorded 8 completed, 4 review_required, 4 blocked, and qualityGate false.',
    'Gateway 11800 and Dashboard 8800 each returned HTTP 200 in the supplied verified probes.'
  );
  const accepted = evaluateRoleSpecificity('researcher', accountedFor, { goal: 'Audit supplied runtime evidence.', runtimeEvidence: evidence });
  assert.equal(accepted.roleSpecificityPassed, true);
});
test('generic nonempty output fails the role-specificity gate and blocks dependents', async () => {
  const result = await runSixteenRoleField({
    goal: 'Check that generic output is not accepted as a specialist deliverable.',
    invoke: async () => ({ response: 'Everything looks fine.', finishReason: 'stop' })
  });
  assert.equal(result.counts.completed, 0);
  assert.equal(result.counts.reviewRequired, 1);
  assert.equal(result.counts.blocked, 15);
  assert.equal(result.roleRecords[0].roleSpecificityPassed, false);
  assert.equal(result.qualityGate.passed, false);
});

test('requirements role receives one bounded targeted repair when its output contract fails', async () => {
  let requirementCalls = 0;
  let repairPrompt = '';
  let repairMaxTokens = null;
  const result = await runSixteenRoleField({
    goal: 'Verify measurable requirements for a local inference workflow using the dashboard and mesh bridge.',
    maxParallel: 2,
    maxTokens: 512,
    invoke: async task => {
      if (task.roleId === 'requirements') {
        requirementCalls += 1;
        if (requirementCalls === 1) return { response: 'Thirteen unstructured requirements were generated.', finishReason: 'stop' };
        repairPrompt = task.prompt;
        repairMaxTokens = task.maxTokens;
        return { response: 'REQ-1 | REQUIREMENT: validate role output | PASS: three unique records | FAIL: missing record\nREQ-2 | REQUIREMENT: persist role checkpoints | PASS: checkpoint exists | FAIL: checkpoint absent\nREQ-3 | REQUIREMENT: reject unsupported runtime claims | PASS: evidence linked | FAIL: evidence missing', finishReason: 'stop' };
      }
      return { response: roleSpecificResponse(task.roleId), finishReason: 'stop' };
    }
  });
  const requirements = result.roleRecords.find(record => record.roleId === 'requirements');
  assert.equal(requirementCalls, 2);
  assert.equal(repairMaxTokens, 512);
  assert.equal(requirements.status, 'completed');
  assert.equal(requirements.roleRepair.attempted, true);
  assert.equal(requirements.roleRepair.accepted, true);
  assert.match(repairPrompt, /Create exactly three distinct requirements/);
  assert.equal(result.counts.completed, 16, JSON.stringify(result.roleRecords.filter(record => record.status !== 'completed')));
});

test('requirements repair prompt demands exact measurable pass and fail fields', () => {
  const role = ROLES.find(item => item.id === 'requirements');
  const prompt = makeRoleRepairPrompt(role, 'Check runtime readiness.', 'Bad draft.');
  assert.match(prompt, /REQ-1 \| REQUIREMENT:/);
  assert.match(prompt, /PASS:/);
  assert.match(prompt, /FAIL:/);
  assert.match(prompt, /EVIDENCE_REQUIRED/);
});

test('requirements validator rejects placeholder fields and accepts three distinct measurable lines', () => {
  const valid = roleSpecificResponse('requirements');
  assert.equal(evaluateRoleSpecificity('requirements', valid).roleSpecificityPassed, true);
  const placeholders = [
    'REQ-1 | REQUIREMENT: testable behavior | PASS: measurable condition | FAIL: measurable rejection condition',
    'REQ-2 | REQUIREMENT: testable behavior | PASS: measurable condition | FAIL: measurable rejection condition',
    'REQ-3 | REQUIREMENT: testable behavior | PASS: measurable condition | FAIL: measurable rejection condition'
  ].join('\n');
  assert.equal(evaluateRoleSpecificity('requirements', placeholders).roleSpecificityPassed, false);
  assert.equal(evaluateRoleSpecificity('requirements', valid + '\nExtra prose').roleSpecificityPassed, false);
});

test('requirements validator rejects plausible-looking but ungrounded invented components', () => {
  const invented = [
    'REQ-1 | REQUIREMENT: Data Processing Engine retrieves Metadata Repository data | PASS: all data retrieved | FAIL: retrieval fails',
    'REQ-2 | REQUIREMENT: User Interface displays retrieved data | PASS: data is visible | FAIL: data is illegible',
    'REQ-3 | REQUIREMENT: Metadata Repository grants access permissions | PASS: access is granted | FAIL: access is denied'
  ].join('\n');
  assert.equal(evaluateRoleSpecificity('requirements', invented, { goal: 'Improve the Requirements role output contract using latest failed-run evidence.' }).roleSpecificityPassed, false);
});

test('requirements can ground system-specific terms in verified runtime evidence and strips unsupported inline fields', () => {
  const evidence = normalizeRuntimeEvidence([
    { subject: 'local Qwen 0.5B inference', status: 'VERIFIED', source: 'local inference smoke test', observedAt: '2026-12-03T18:18:00Z', value: 'exact token returned in 2661 ms' },
    { subject: 'HeavenzFire gateway 11800', status: 'VERIFIED', source: 'loopback health probe', observedAt: '2026-12-03T18:18:00Z', value: 'HTTP 200' },
    { subject: 'Unified Field dashboard 8800', status: 'VERIFIED', source: 'loopback health probe', observedAt: '2026-12-03T18:18:00Z', value: 'HTTP 200' }
  ]);
  const raw = [
    'REQ-1 | REQUIREMENT: local Qwen 0.5B inference returns the requested exact token | PASS: expected exact token is returned within 2661 ms | FAIL: response token differs or the request exceeds the measured latency | EVIDENCE_REQUIRED: retained inference smoke output',
    'REQ-2 | REQUIREMENT: HeavenzFire gateway 11800 returns a successful health response | PASS: loopback health probe returns HTTP 200 | FAIL: health probe returns any non-200 response | EVIDENCE_REQUIRED: retained gateway probe',
    'REQ-3 | REQUIREMENT: Unified Field dashboard 8800 exposes a successful health response | PASS: loopback health probe returns HTTP 200 | FAIL: health probe returns any non-200 response | EVIDENCE_REQUIRED: retained dashboard probe'
  ].join('\n');
  const normalized = normalizeRoleResponse('requirements', raw);
  assert.equal(normalized.split('\n').length, 3);
  assert.doesNotMatch(normalized, /EVIDENCE_REQUIRED/);
  assert.equal(evaluateRoleSpecificity('requirements', raw, { goal: 'Evaluate the HeavenzFire local-first execution system.', runtimeEvidence: evidence }).roleSpecificityPassed, true);
  assert.equal(evaluateRoleSpecificity('requirements', raw, { goal: 'Evaluate the HeavenzFire local-first execution system.' }).roleSpecificityPassed, false);
});

test('structured role normalizer joins bullet continuations without hiding duplicate labels', () => {
  const researcher = [
    'SUPPLIED_FACTS:', '- 131/131 combined regression tests passed with zero failures and exit code 0.',
    'INFERENCES:', '- No inference is claimed; the supplied facts do not establish a further deduction.',
    'UNKNOWNS:', '- Cross-device Windows and Android execution is not independently verified.',
    'EVIDENCE_REQUIRED:', '- Retain the JSON run report and independent device integration test output.'
  ].join('\n');
  const normalized = normalizeRoleResponse('researcher', researcher);
  assert.equal(normalized.split('\n').length, 4);
  assert.match(normalized, /SUPPLIED FACTS: 131\/131/);
  assert.equal(evaluateRoleSpecificity('researcher', researcher).roleSpecificityPassed, true);
  const duplicate = normalizeRoleResponse('researcher', researcher + '\nINFERENCES: duplicate field');
  assert.equal(evaluateRoleSpecificity('researcher', duplicate).roleSpecificityPassed, false);
});

test('test engineer normalizer preserves one multiline test and its proposed status', () => {
  const raw = [
    'TEST_ID: TST-HF-ROLE-001', 'PRECONDITIONS:', '- QuantumLab workspace and local model available.',
    'ACTION:', '- Run the role-contract regression test.',
    'EXPECTED_RESULT:', '- Missing required fields remain review_required and dependents are blocked.',
    'NEGATIVE_CASE:', '- A response omits a required label.',
    'EVIDENCE_ARTIFACT:', '- Retained JSON run report and node --test assertion output.',
    'EXECUTION_STATUS: PROPOSED'
  ].join('\n');
  const normalized = normalizeRoleResponse('test-engineer', raw);
  assert.equal(normalized.split('\n').length, 7);
  assert.equal(evaluateRoleSpecificity('test-engineer', raw).roleSpecificityPassed, true);
});

test('reliability validator accepts a grounded dependency-failure and recovery contract', () => {
  const response = [
    'FAILURE MODE: A model response omits required role fields, so the role fails validation and dependent roles are blocked.',
    'TRIGGER: A required label is missing or the response is malformed or truncated.',
    'DETECTION: roleSpecificityPassed, role status, and missing-field signals appear in the retained JSON run report.',
    'CONTAINMENT: Do not dispatch dependent roles unless every prerequisite has status completed; preserve the failed record.',
    'RECOVERY: Correct the role prompt, rerun the affected role, and verify the persisted checkpoint before resuming dependents.',
    'IDEMPOTENCY: Use a unique runId and one active writer; retries create a new run record and never overwrite prior evidence.',
    'PERSISTENCE_CHECK: Compare runId, role counts, per-role checkpoint statuses, and SHA-256 of the retained JSON report.'
  ].join('\n');
  assert.equal(evaluateRoleSpecificity('reliability-engineer', response).roleSpecificityPassed, true);
});

test('documentation validator accepts the current 131-test runbook without stale lock assumptions', () => {
  const response = [
    'PRECONDITIONS: Run from the QuantumLab workspace with required loopback services and local model available; do not start a second process while a run is active.',
    'PROCEDURE: Run node --check on the orchestrator, then node --test on the orchestrator, Selene integration, and dashboard test files.',
    'EXPECTED OUTPUT: The combined regression suite reports 131/131 passing, zero failures, and exit code 0.',
    'RECOVERY: Inspect the timestamped JSON report and missing role signals, wait for the active run to exit, then rerun the failed role.',
    'ROLLBACK: Restore a verified timestamped backup if one exists, or revert only the scoped source and test patch after reviewing the diff.',
    'LIMITATIONS: Structural acceptance is not semantic sign-off; release remains HOLD pending independent semantic review and cross-device validation.'
  ].join('\n');
  assert.equal(evaluateRoleSpecificity('documentation', response).roleSpecificityPassed, true);
});

test('role-specific repair prompts provide bounded one-case recovery instructions', () => {
  const evidence = [{subject:'targeted automated tests',status:'VERIFIED',source:'node --test output',observedAt:'2026-12-03T18:28:30Z',value:'131/131 passed; zero failures'}];
  for (const roleId of ['integrator','test-engineer','reliability-engineer','performance-analyst','documentation','release-manager','synthesis']) {
    const prompt = makeRoleRepairPrompt(ROLES.find(role => role.id === roleId), 'Audit the local role DAG.', 'UNKNOWN', evidence);
    assert.match(prompt, /Supplied runtime evidence/);
    assert.match(prompt, /Do not invent|one test case only|one active writer/i);
  }
  const synthesisPrompt = makeRoleRepairPrompt(ROLES.find(role => role.id === 'synthesis'), 'Audit the local role DAG.', 'UNKNOWN', evidence);
  assert.match(synthesisPrompt, /release-manager HOLD/);
  assert.match(synthesisPrompt, /independent end-to-end integration evidence/);
  const releasePrompt = makeRoleRepairPrompt(ROLES.find(role => role.id === 'release-manager'), 'Audit the local role DAG.', 'UNKNOWN', evidence);
  assert.match(releasePrompt, /GATE: Require all role contracts/);
  assert.match(releasePrompt, /HOLD; no deployment/);
  const integratorPrompt = makeRoleRepairPrompt(ROLES.find(role => role.id === 'integrator'), 'Audit the local role DAG.', 'UNKNOWN', evidence);
  assert.match(integratorPrompt, /exactly six lines/);
  assert.match(integratorPrompt, /builder status is completed/);
  const testPrompt = makeRoleRepairPrompt(ROLES.find(role => role.id === 'test-engineer'), 'Audit the local role DAG.', 'UNKNOWN', evidence);
  assert.match(testPrompt, /one test case only/);
  assert.match(testPrompt, /EXECUTION_STATUS: PROPOSED/);
});

test('researcher repair prompt requires all four exact fields and an explicit no-inference fallback', () => {
  const role = ROLES.find(item => item.id === 'researcher');
  const prompt = makeRoleRepairPrompt(role, 'Audit the supplied runtime evidence.', 'SUPPLIED_FACTS: partial draft');
  for (const field of ['SUPPLIED_FACTS:', 'INFERENCES:', 'UNKNOWNS:', 'EVIDENCE_REQUIRED:']) assert.ok(prompt.includes(field), field);
  assert.match(prompt, /Do not omit INFERENCES or UNKNOWNS/);
  assert.match(prompt, /No inference is claimed/);
});

test('requirements normalizer repairs missing delimiters without weakening field or grounding checks', () => {
  const raw = 'REQ-1 | REQUIREMENT: Every role response must satisfy its role-specific output contract PASS: Response meets the role contract and is not truncated FAIL: Response is empty, truncated, or missing required role signals REQ-2 | REQUIREMENT: Every dependent role must wait for completed prerequisites PASS: All prerequisite roles have completed status before dispatch FAIL: Any prerequisite is failed, blocked, or incomplete REQ-3 | REQUIREMENT: Every runtime claim must be linked to independent evidence PASS: Each claim has a retained log or test artifact FAIL: Any claim lacks its supporting evidence artifact';
  const normalized = normalizeRoleResponse('requirements', raw);
  assert.equal(normalized.split('\n').length, 3);
  assert.equal(evaluateRoleSpecificity('requirements', raw, { goal: 'Improve the continuous local breakthrough loop.' }).roleSpecificityPassed, true);
});

test('builder validator requires supplied file paths and all four deliverable fields on three bullets', () => {
  const valid = roleSpecificResponse('builder');
  assert.equal(evaluateRoleSpecificity('builder', valid).roleSpecificityPassed, true);
  const invented = valid.replace(/sixteen-role-orchestrator.cjs/g, '/path/to/my/file.js').replace(/sixteen-role-orchestrator.test.cjs/g, '/path/to/my/file.js');
  assert.equal(evaluateRoleSpecificity('builder', invented).roleSpecificityPassed, false);
  const missing = valid.replace(/VERIFICATION:/g, 'CHECK:');
  assert.equal(evaluateRoleSpecificity('builder', missing).roleSpecificityPassed, false);
});

test('builder normalizer separates compact model output into three grounded deliverables', () => {
  const compact = roleSpecificResponse('builder').replace(/\n/g, ' ');
  assert.equal(evaluateRoleSpecificity('builder', compact).roleSpecificityPassed, true);
});

test('runtime evidence prompt tuples preserve every source and timestamp with less token overhead', () => {
  const evidence = normalizeRuntimeEvidence([
    { subject: 'Mesh bridge port 8081', status: 'VERIFIED', source: 'http://127.0.0.1:8081/health', observedAt: '2026-12-07T17:32:06Z', value: 'HTTP 200' },
    { subject: 'Orchestrator service port 18797', status: 'VERIFIED', source: 'http://127.0.0.1:18797/health', observedAt: '2026-12-07T17:32:07Z', value: 'HTTP 200' }
  ]);
  const prompt = makePrompt(ROLES.find(role => role.id === 'researcher'), 'READ-ONLY; preserve work.', [], evidence);
  assert.match(prompt, /Runtime evidence tuples \[subject,status,source,observedAt,value\]/);
  for (const item of evidence) {
    assert.ok(prompt.includes(item.subject));
    assert.ok(prompt.includes(item.status));
    assert.ok(prompt.includes(item.source));
    assert.ok(prompt.includes(item.observedAt));
    assert.ok(prompt.includes(item.value));
  }
  assert.ok(prompt.length < 2400, 'compact evidence tuples must reduce context consumption');
});
test('bounds prompt context for large prerequisite sets', () => {
  const role = ROLES.find(item => item.id === 'synthesis');
  const dependencies = Array.from({ length: 11 }, (_, index) => ({
    id: 'dependency-' + index,
    status: 'completed',
    response: 'Evidence summary '.repeat(40)
  }));
  const prompt = makePrompt(role, 'Goal context '.repeat(300), dependencies);
  assert.ok(prompt.length < 3500, 'prompt must remain bounded for the 1,024-token runtime');
  assert.match(prompt, /Role: Synthesis/);
  assert.match(prompt, /Prerequisite findings/);
  assert.match(prompt, /Goal:/);
});
test('passes a strict system contract to model calls', async () => {
  let captured;
  await runSixteenRoleField({
    goal: 'Use only supplied facts about the dashboard and mesh bridge.',
    invoke: async request => {
      captured = request;
      return { response: roleSpecificResponse(request.roleId), finishReason: 'stop' };
    }
  });
  assert.match(captured.systemPrompt, /Never invent components/);
  assert.equal(captured.temperature, 0);
});
test('designer contract requires explicit verified fields', () => {
  const role = ROLES.find(item => item.id === 'designer');
  const prompt = makePrompt(role, 'Verified component A and component B.', []);
  for (const field of ['PRODUCER:', 'CONSUMER:', 'STATE:', 'FAILURE:', 'UNKNOWN']) {
    assert.ok(prompt.includes(field), field);
  }
});
test('builder normalizer groups line-separated fields', () => {
  const raw = [
    'FILE: sixteen-role-orchestrator.cjs',
    'PROPOSED CHANGE: propose change to bounded prompt construction',
    'DEPENDENCIES: role schema',
    'VERIFICATION: prompt bounds test',
    'FILE: sixteen-role-orchestrator.test.cjs',
    'PROPOSED CHANGE: propose change to prompt boundary tests',
    'DEPENDENCIES: prompt contract',
    'VERIFICATION: node --test',
    'FILE: sixteen-role-orchestrator.cjs',
    'PROPOSED CHANGE: propose change to evidence labeling',
    'DEPENDENCIES: role schema',
    'VERIFICATION: reject ungrounded output'
  ].join('\n');
  const normalized = normalizeRoleResponse('builder', raw);
  assert.equal(normalized.split('\n').length, 3);
  assert.equal(evaluateRoleSpecificity('builder', raw).roleSpecificityPassed, true);
});

test('security reviewer contract requires three explicit evidence-bound lines', () => {
  const role = ROLES.find(item => item.id === 'security-reviewer');
  const prompt = makePrompt(role, 'Verified gateway and orchestrator.', []);
  for (const field of ['ASSET:', 'TRUST BOUNDARY:', 'THREAT:', 'IMPACT:', 'MITIGATION:', 'NEGATIVE TEST:', 'STATUS: SOURCE_ASSERTED']) {
    assert.ok(prompt.includes(field), field);
  }
});
test('builder rejects unrelated runtime configuration proposals', () => {
  const valid = roleSpecificResponse('builder');
  const unrelated = valid
    .replace('propose a change to the builder contract', 'update HTTP port configuration')
    .replace('propose a change to the builder fixture', 'update gateway port configuration');
  assert.equal(evaluateRoleSpecificity('builder', unrelated).roleSpecificityPassed, false);
});

test('builder repair requests retain the strict system prompt', async () => {
  const seen = [];
  await runSixteenRoleField({
    goal: 'Use only supplied facts about the dashboard and mesh bridge.',
    invoke: async request => {
      seen.push(request);
      if (request.roleId === 'builder' && !request.repairAttempt) {
        return { response: 'FILE: unknown.js', finishReason: 'stop' };
      }
      return { response: roleSpecificResponse(request.roleId), finishReason: 'stop' };
    }
  });
  const repair = seen.find(request => request.roleId === 'builder' && request.repairAttempt === 1);
  assert.ok(repair);
  assert.match(repair.systemPrompt, /Never invent components/);
});
test('builder prompt isolates source changes from runtime ports', () => {
  const role = ROLES.find(item => item.id === 'builder');
  const prompt = makePrompt(role, 'Ports 8800 and 11800 are live.', []);
  assert.match(prompt, /makePrompt context limits/);
  assert.match(prompt, /Do not propose runtime port/);
  assert.doesNotMatch(prompt, /Ports 8800 and 11800/);
  const repair = makeRoleRepairPrompt(role, 'Ports 8800 and 11800 are live.', 'Update port 8800.');
  assert.match(repair, /makePrompt context budget/);
  assert.match(repair, /builder validator grounding/);
  assert.doesNotMatch(repair, /Update port 8800/);
});
test('role contracts require exact structured fields', () => {
  for (const [roleId, fields] of [
    ['researcher', ['SUPPLIED_FACTS:', 'INFERENCES:', 'UNKNOWNS:', 'EVIDENCE_REQUIRED:']],
    ['test-engineer', ['TEST_ID:', 'PRECONDITIONS:', 'ACTION:', 'EXPECTED_RESULT:', 'NEGATIVE_CASE:', 'EVIDENCE_ARTIFACT:', 'EXECUTION_STATUS:']],
    ['adversarial-verifier', ['CLAIM:', 'COUNTEREXAMPLE:', 'NEGATIVE TEST:', 'EXPECTED REJECTION:', 'FAILURE CONDITION:']],
    ['reliability-engineer', ['FAILURE MODE:', 'TRIGGER:', 'DETECTION:', 'CONTAINMENT:', 'RECOVERY:', 'IDEMPOTENCY:', 'PERSISTENCE CHECK:']],
    ['performance-analyst', ['METRICS:', 'MEASUREMENT:', 'BASELINE:', 'BOTTLENECK HYPOTHESIS:', 'SAFE EXPERIMENT:']],
    ['documentation', ['PRECONDITIONS:', 'PROCEDURE:', 'EXPECTED OUTPUT:', 'RECOVERY:', 'ROLLBACK:', 'LIMITATIONS:']],
    ['evidence-auditor', ['CLAIM:', 'SOURCE:', 'INDEPENDENT_PROOF:', 'STATUS:', 'REQUIRED_EVIDENCE:']],
    ['release-manager', ['GATE:', 'STATUS:', 'BLOCKED:', 'HOLD:']],
    ['synthesis', ['DECISION:', 'ACTIONS:', 'RISKS:', 'EVIDENCE GAPS:']]
  ]) {
    const role = ROLES.find(item => item.id === roleId);
    const prompt = makePrompt(role, 'Verified local runtime facts.', []);
    for (const field of fields) assert.ok(prompt.includes(field), roleId + ' ' + field);
  }
});

test('file-backed runtime evidence is normalized, hashed, and constrained to QuantumLab', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { readRuntimeEvidenceFile } = require('./sixteen-role-orchestrator.cjs');
  fs.mkdirSync(path.join(__dirname, 'reports'), { recursive: true });
  const dir = fs.mkdtempSync(path.join(__dirname, 'reports', 'evidence-fixture-'));
  try {
    const file = path.join(dir, 'runtime-evidence.json');
    fs.writeFileSync(file, JSON.stringify([{
      subject: 'fixture endpoint', status: 'VERIFIED', source: 'isolated test fixture',
      observedAt: '2026-12-04T02:00:00.000Z', value: 'HTTP 200'
    }]));
    const result = readRuntimeEvidenceFile(file);
    assert.equal(result.records.length, 1);
    assert.equal(result.records[0].status, 'VERIFIED');
    assert.match(result.sha256, /^[a-f0-9]{64}$/);
    assert.match(result.source, /evidence-fixture-/);
    assert.throws(() => readRuntimeEvidenceFile(path.join(require('node:os').tmpdir(), 'outside-evidence.json')), /inside the QuantumLab workspace/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('append-only checkpoint journal records every terminal role state and verifies its digest', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { verifyCheckpointJournal } = require('./sixteen-role-orchestrator.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-checkpoints-'));
  try {
    const result = await runSixteenRoleField({
      goal: 'Verify durable role checkpoints on a deliberately rejected first role.',
      maxParallel: 1,
      persistCheckpoints: true,
      checkpointDir: dir,
      invoke: async () => ({ response: 'malformed response', finishReason: 'stop' })
    });
    assert.equal(result.counts.reviewRequired, 1);
    assert.equal(result.counts.blocked, 15);
    assert.equal(result.checkpointIntegrity.enabled, true);
    assert.equal(result.checkpointIntegrity.valid, true);
    assert.equal(result.checkpointIntegrity.terminalRoleCount, 16);
    assert.match(result.checkpointIntegrity.sha256, /^[a-f0-9]{64}$/);
    const journal = path.join(dir, 'sixteen-role-' + result.runId + '.checkpoints.jsonl');
    assert.equal(fs.existsSync(journal), true);
    const verified = verifyCheckpointJournal(journal, result.runId, ROLES.map(role => role.id));
    assert.equal(verified.valid, true);
    assert.equal(verified.terminalRoleCount, 16);
    assert.ok(verified.eventCount >= 17);
    assert.equal(result.qualityGate.passed, false, 'a valid journal must not override failed role contracts');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('LOKI is the adversarial-verifier identity with bounded authority', () => {
 const loki = ROLES.find(role => role.id === 'adversarial-verifier');
 assert.ok(loki); assert.equal(LOKI_PROFILE.aliasOf, 'adversarial-verifier'); assert.equal(loki.codename, 'LOKI');
 assert.match(loki.title, /LOKI/); assert.deepEqual(loki.dependsOn, ['builder', 'security-reviewer']); assert.equal(ROLES.length, 16);
 assert.ok(LOKI_PROFILE.prohibited.includes('approve or dispatch tasks')); assert.ok(LOKI_PROFILE.prohibited.includes('execute model output'));
});

test('LOKI model routing alias maps to the existing adversarial-verifier slot', async () => {
 const calls=[]; const result=await runSixteenRoleField({goal:'Test a bounded local orchestration run using the dashboard and mesh bridge; verify LOKI role routing.',endpoint:'http://127.0.0.1:11800',model:'qwen2.5:0.5b',roleModels:{loki:'heavenzfire-qwen-0.5b'},maxParallel:1,invoke:async task=>{calls.push(task);return {response:roleSpecificResponse(task.roleId),finishReason:'stop',durationMs:1};}});
 const record=result.roleRecords.find(item=>item.roleId==='adversarial-verifier');
 assert.equal(record.model,'heavenzfire-qwen-0.5b');
 assert.equal(result.roleCount,16); assert.equal(result.counts.completed,16,JSON.stringify(result.roleRecords.filter(x=>x.status!=="completed"))); assert.equal(result.qualityGate.semanticReviewRequired,true);
});

test('LOKI rejects duplicate alias and canonical model routing for the same slot', async () => {
 await assert.rejects(runSixteenRoleField({goal:'Reject ambiguous LOKI routing configuration.',roleModels:{loki:'model-a','adversarial-verifier':'model-b'},invoke:async()=>({response:'unused',finishReason:'stop'})}),/duplicate role alias/);
});
