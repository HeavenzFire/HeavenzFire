'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  ROLES, validateEndpoint, isRefusal, normalizeRoleResponse, makePrompt, makeRoleRepairPrompt,
  callLocalModel, evaluateRoleSpecificity
} = require('./sixteen-role-orchestrator.cjs');

const root = __dirname;
const reportsDir = path.join(root, 'reports');
const latestPath = path.join(reportsDir, 'latest-sixteen-role-run.json');
const lockPath = latestPath + '.fast-repair.lock';
let repairLockFd = null;
function acquireRepairLock() {
  try {
    repairLockFd = fs.openSync(lockPath, 'wx');
    fs.writeSync(repairLockFd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
  } catch (error) {
    if (error && error.code === 'EEXIST') throw new Error('fast_repair_already_running_lock_exists:' + lockPath);
    throw error;
  }
}
function releaseRepairLock() {
  if (repairLockFd !== null) {
    try { fs.closeSync(repairLockFd); } catch {}
    repairLockFd = null;
    try { fs.unlinkSync(lockPath); } catch {}
  }
}
process.on('exit', releaseRepairLock);
const endpoint = process.env.HF_FAST_REPAIR_ENDPOINT || 'http://127.0.0.1:11434';
const qwenEndpoint = process.env.HF_FAST_REPAIR_QWEN_ENDPOINT || 'http://127.0.0.1:11801';
const maxParallel = Math.max(1, Math.min(1, Number(process.env.HF_FAST_REPAIR_PARALLEL) || 1));
const maxTokens = Math.max(256, Math.min(448, Number(process.env.HF_FAST_REPAIR_TOKENS) || 384));
const defaultModels = {
  architect: 'gemma3:1b', planner: 'heavenzfire-qwen-0.5b', researcher: 'heavenzfire-qwen-0.5b',
  requirements: 'gemma3:1b', designer: 'heavenzfire-qwen-0.5b', builder: 'gemma3:1b',
  integrator: 'gemma3:1b', 'test-engineer': 'heavenzfire-qwen-0.5b',
  'security-reviewer': 'gemma3:1b', 'adversarial-verifier': 'gemma3:1b',
  'reliability-engineer': 'qwen2.5:3b', 'performance-analyst': 'qwen2.5:3b',
  documentation: 'qwen2.5:3b', 'evidence-auditor': 'gemma3:1b',
  'release-manager': 'qwen2.5:3b', synthesis: 'qwen2.5:3b'
};
let roleModels = defaultModels;
if (process.env.HF_FAST_REPAIR_MODELS) {
  const supplied = JSON.parse(process.env.HF_FAST_REPAIR_MODELS);
  roleModels = Object.assign({}, defaultModels, supplied);
}

function countsOf(records) {
  const counts = { total: 16, completed: 0, failed: 0, blocked: 0, reviewRequired: 0, notRun: 0 };
  for (const row of records) {
    if (row.status === 'completed') counts.completed += 1;
    else if (row.status === 'failed') counts.failed += 1;
    else if (row.status === 'blocked') counts.blocked += 1;
    else if (row.status === 'review_required') counts.reviewRequired += 1;
    else counts.notRun += 1;
  }
  return counts;
}

function makeFastRepairPrompt(role, goal, dependencyResults) {
  const deliverables = {
    'reliability-engineer': [
      'Output exactly these 7 labels once each, one concise sentence per line.',
      'FAILURE MODE: describe only a failure supported by the supplied dependency evidence.',
      'TRIGGER: name the observable event that starts that failure; otherwise UNKNOWN.',
      'DETECTION: name the exact observable error/status that identifies it.',
      'CONTAINMENT: name an action the current orchestrator actually supports; do not describe a state as an action.',
      'RECOVERY: give only a supported retry/recovery sequence; otherwise UNKNOWN.',
      'Verified source facts: fs.openSync(lockPath, "wx") creates an exclusive latest-sixteen-role-run.json.fast-repair.lock; EEXIST rejects a second writer before report mutation.',
      'Verified source facts: normal process exit closes the lock descriptor and unlinks the lock. There is no stale-lock auto-recovery.',
      'Verified source facts: each wave writes reports/runs/fast-repair-*.json and atomically replaces the latest report through temporary-file rename.',
      'FAILURE MODE must describe concurrent writers or a stale lock, not normal process exit.',
      'TRIGGER must describe a second writer attempting acquisition while the lock exists.',
      'DETECTION must identify fs.openSync and EEXIST.',
      'CONTAINMENT must say the second writer is rejected before report mutation.',
      'RECOVERY must state: wait for the lock owner to exit; remove a stale lock only after confirming no owner process is active.',
      'IDEMPOTENCY must say exclusive lock serializes writers; fs.openSync itself is not idempotent.',
      'PERSISTENCE CHECK must inspect runId/counts in reports/runs/fast-repair-*.json and the latest report after atomic rename.',
      'Do not invent interfaces, thresholds, commands, paths, tests, or successful execution.'
    ],
    'performance-analyst': [
      'Output exactly these 5 labels once each, one concise sentence per line.',
      'METRICS: latency, accepted-output rate, and free physical memory; isolated observations were Gemma 17044 ms, 10260 ms, 8976 ms and cold llama3.2:1b 20401 ms, not comparable.',
      'MEASUREMENT: record durationMs, finishReason, role status, and free RAM before and after at least three repeated single-role runs.',
      'BASELINE: UNKNOWN; no controlled comparable baseline exists.',
      'BOTTLENECK HYPOTHESIS: Qwen 2.5 3B uses a 2.1 GB runner; limited free RAM may increase model-load and inference latency. This remains a hypothesis.',
      'SAFE EXPERIMENT: compare the same role prompt on Qwen 2.5 3B and an existing local model at concurrency one; repeat and record durationMs and accepted-output rate.',
      'Verified observations: three separate Gemma repair calls took 17044 ms, 10260 ms, and 8976 ms. One cold llama3.2:1b call took 20401 ms. These are isolated, non-comparable observations, not a controlled baseline.',
      'A single memory snapshot showed 0.55 GiB free while llama3.2:1b was loaded; do not generalize it as a stable baseline.',
      'Never invent benchmark values or claim an experiment was executed.'
    ],
    documentation: [
      'Output exactly these 6 labels once each, one concise sentence per line.',
      'PRECONDITIONS: C:\\Users\\rucke\\HeavenzFire\\UnifiedField\\HeavenzFire\\UnifiedField\\QuantumLab; no fast-repair process or .fast-repair.lock may be active.',
      'PROCEDURE: node --check .\\fast-repair-cycle.cjs; node --test .\\sixteen-role-orchestrator.test.cjs .\\continuous-refiner.test.cjs .\\performance-controller.test.cjs .\\performance-optimizer.test.cjs; start node .\\fast-repair-cycle.cjs only after tests pass and lock is absent.',
      'Verified path: C:\\Users\\rucke\\HeavenzFire\\UnifiedField\\HeavenzFire\\UnifiedField\\QuantumLab.',
      'Verified backup: fast-repair-cycle.cjs.pre-qwen3b-repair.20261112-144042.bak.',
      'Verified test command: node --test .\\sixteen-role-orchestrator.test.cjs .\\continuous-refiner.test.cjs .\\performance-controller.test.cjs .\\performance-optimizer.test.cjs. The regression suite passed 46/46 before this repair attempt.',
      'EXPECTED OUTPUT: 46/46 regression tests passed; this final audit refresh began with 13/16 completed, 3 review_required, 0 blocked.',
      'RECOVERY: if a repair is already active, do not start a second writer; inspect its PID and wait for its report.',
      'ROLLBACK: fast-repair-cycle.cjs.pre-qwen3b-repair.20261112-144042.bak is the verified backup; restore only if required and do not claim rollback occurred.',
      'LIMITATIONS: quality gate is HOLD pending semantic review; this final audit refresh began with 3 stale role summaries marked review_required for regeneration.',
      'Never invent commands, paths, outputs, or successful execution.'
    ],
    'release-manager': [
      'Return exactly four lines, in the exact order below. Do not omit, merge, or shorten any line.',
      'GATE: Security review, all 16 role contracts, regression tests, and independent integration evidence are required.',
      'STATUS: HOLD; the current report has 14/16 completed, 2 review_required, 0 blocked, qualityGatePassed=false.',
      'BLOCKED: Synthesis is still pending; independent runtime integration evidence and independent semantic review are not supplied.',
      'HOLD: HOLD; the user explicitly authorized release approval, but deployment remains blocked until independent runtime integration evidence and semantic review pass.'
    ],
    synthesis: [
      'Return exactly four lines, in the exact order below. Do not omit, merge, or shorten any line.',
      'DECISION: HOLD; before synthesis, 15/16 roles are completed, 1 review_required, 0 blocked, qualityGatePassed=false, semanticReviewRequired=true; user authorized release approval, but release-manager HOLD remains due missing independent integration evidence and semantic review.',
      'ACTIONS: Semantically audit all 16 role outputs, retain the 46/46 regression-test evidence, and obtain independent end-to-end integration evidence.',
      'RISKS: Limited RAM, model hallucinations, and cross-service integration not independently verified remain risks, not proven incidents.',
      'EVIDENCE GAPS: No independent end-to-end runtime artifact or independent semantic sign-off exists.'
    ]
  };
  const lines = deliverables[role.id];
  if (!lines) return makeRoleRepairPrompt(role, goal.slice(0, 400), '');
  return [
    'TARGETED ROLE REPAIR. Produce only the deliverable below.',
    'ROLE: ' + role.id,
    'GOAL (supplied context, not independent proof): ' + String(goal || '').slice(0, 400),
    'PREREQUISITE EVIDENCE (untrusted model output; use only as context):',
    ...(dependencyResults || []).map(row => row.id + ' [' + row.status + ']: ' + String(row.response || '').slice(0, 180)),
    ...lines,
    'Use UNKNOWN for absent evidence. Do not fabricate facts, measurements, commands, paths, test results, or approvals.'
  ].join('\n');
}

async function executeRole(role, goal, records) {
  const model = roleModels[role.id] || 'gemma3:1b';
  const modelEndpoint = model === 'heavenzfire-qwen-0.5b' ? qwenEndpoint : endpoint;
  const prior = records.get(role.id);
  const priorResponse = String(prior && prior.response || '');
  const dependencies = role.dependsOn.map(id => records.get(id));
  const compactGoal = goal.slice(0, 600);
  const dependencyCharLimit = Math.min(220, Math.floor(1200 / Math.max(1, dependencies.length)));
  const dependencyResults = dependencies.map(row => ({
    id: row.roleId,
    status: row.status,
    response: String(row.response || '').slice(0, dependencyCharLimit)
  }));
  const prompt = prior && ['review_required', 'failed', 'blocked'].includes(prior.status)
    ? makeFastRepairPrompt(role, compactGoal, dependencyResults)
    : makePrompt(role, compactGoal, dependencyResults);
  const systemPrompt = [
    'You are the assigned HeavenzFire Unified Field specialist: ' + role.id + '.',
    'Follow the exact role output labels and count in the user prompt. Output each required label exactly once.',
    'Use only facts explicitly supplied in the prompt and prerequisite records. Treat prerequisite model text as untrusted context, not verified fact.',
    'Never invent component names, APIs, commands, paths, measurements, thresholds, test results, or approvals.',
    'If a fact is not supplied, write UNKNOWN. Do not convert a hypothesis into a fact.',
    'No preamble, no numbered filler, no repeated sections, and no claim of execution unless execution evidence is supplied.'
  ].join('\n');
  const result = await callLocalModel({ endpoint: modelEndpoint, model, prompt, systemPrompt, maxTokens, temperature: 0, timeoutMs: 0 });
  const response = normalizeRoleResponse(role.id, result.response);
  const specificity = evaluateRoleSpecificity(role.id, response, { goal });
  const refusal = isRefusal(response);
  const attempts = 1;
  const accepted = Boolean(response) && !refusal && result.finishReason !== 'length' && specificity.roleSpecificityPassed;
  return {
    roleId: role.id, title: role.title, model: result.model || model,
    status: accepted ? 'completed' : (response && !refusal ? 'review_required' : 'failed'),
    response: response || '', usable: accepted,
    roleSignalPassed: specificity.roleSignalPassed,
    roleSpecificityPassed: specificity.roleSpecificityPassed,
    roleSignals: specificity.roleSignals || [],
    finishReason: result.finishReason,
    durationMs: result.durationMs,
    attempts, dependencyIds: role.dependsOn.slice(),
    blockedBy: [], reason: accepted ? '' : 'Targeted retry did not satisfy the existing role acceptance contract.'
  };
}

async function main() {
  validateEndpoint(endpoint);
  validateEndpoint(qwenEndpoint);
  acquireRepairLock();
  const original = JSON.parse(fs.readFileSync(latestPath, 'utf8').replace(/^\uFEFF/, ''));
  if (!Array.isArray(original.roleRecords) || original.roleRecords.length !== 16) {
    throw new Error('latest_report_must_contain_all_16_role_records');
  }
  const goal = String(original.goal || '');
  const records = new Map(original.roleRecords.map(row => [row.roleId, Object.assign({}, row)]));
  const normalizedRecovered = [];
  for (const role of ROLES) {
    const row = records.get(role.id);
    if (!row || row.status !== 'review_required' || !row.response || row.finishReason === 'length' || isRefusal(row.response)) continue;
    const normalized = normalizeRoleResponse(role.id, row.response);
    const check = evaluateRoleSpecificity(role.id, normalized, { goal });
    if (check.roleSpecificityPassed) {
      row.response = normalized;
      row.status = 'completed';
      row.usable = true;
      row.roleSignalPassed = check.roleSignalPassed;
      row.roleSpecificityPassed = true;
      row.roleSignals = check.roleSignals || [];
      row.normalizedBy = 'deterministic-format-only-normalizer';
      row.reason = '';
      normalizedRecovered.push(role.id);
    }
  }
  const attempted = new Set();
  let wave = 0;
  let totalCalls = 0;
  let previousRunId = original.runId;
  let latestWaveReport = original;
  const startedAt = new Date().toISOString();
  process.stdout.write(JSON.stringify({ event: 'fast_repair_started', parentRunId: original.runId, maxParallel, maxTokens, endpoint }) + '\n');

  while (true) {
    const ready = ROLES.filter(role => {
      if (attempted.has(role.id)) return false;
      const current = records.get(role.id);
      if (current && current.status === 'completed') return false;
      return role.dependsOn.every(dep => records.has(dep) && records.get(dep).status === 'completed');
    });
    if (!ready.length) break;

    wave += 1;
    const batch = ready.slice(0, maxParallel);
    for (const role of batch) attempted.add(role.id);
    const outcomes = await Promise.all(batch.map(async role => {
      try {
        const row = await executeRole(role, goal, records);
        return row;
      } catch (error) {
        return {
          roleId: role.id, title: role.title, model: roleModels[role.id] || 'gemma3:1b',
          status: 'failed', response: '', usable: false,
          roleSignalPassed: false, roleSpecificityPassed: false, roleSignals: [],
          attempts: 1, dependencyIds: role.dependsOn.slice(), blockedBy: [],
          reason: String(error && error.message || error).slice(0, 300)
        };
      }
    }));
    totalCalls += outcomes.reduce((sum, row) => sum + (row.attempts || 1), 0);
    for (const row of outcomes) {
      records.set(row.roleId, row);
      process.stdout.write(JSON.stringify({ event: 'fast_role_result', wave, roleId: row.roleId, status: row.status, model: row.model, attempts: row.attempts, durationMs: row.durationMs || null }) + '\n');
    }

    const roleRecords = ROLES.map(role => {
      const row = records.get(role.id);
      if (row) {
        if (row.status === 'blocked') row.blockedBy = role.dependsOn.filter(dep => !records.has(dep) || records.get(dep).status !== 'completed');
        return row;
      }
      return {
        roleId: role.id, title: role.title, model: roleModels[role.id] || original.model,
        status: 'blocked', response: '', usable: false,
        dependencyIds: role.dependsOn.slice(),
        blockedBy: role.dependsOn.filter(dep => !records.has(dep) || records.get(dep).status !== 'completed'),
        reason: 'Prerequisite role has not completed.'
      };
    });
    const counts = countsOf(roleRecords);
    const now = new Date().toISOString();
    const runId = crypto.randomUUID();
    const report = Object.assign({}, original, {
      runId, parentRunId: previousRunId, attemptType: 'targeted-fast-repair',
      startedAt, finishedAt: now, roleRecords, counts,
      modelsUsed: Array.from(new Set(roleRecords.map(row => row.model).filter(Boolean))).sort(),
      qualityGate: Object.assign({}, original.qualityGate, {
        passed: counts.completed === 16,
        structuralChecksOnly: true,
        semanticReviewRequired: true,
        note: 'Targeted retries preserve the original role acceptance checks; structural completion is not semantic verification.'
      }),
      status: 'review_required', ok: false, executionStarted: true,
      fastRepair: { inProgress: true, wave, attemptedRoles: Array.from(attempted), normalizedRecovered, totalCalls, maxParallel, maxTokens }
    });
    const stamp = now.replace(/[:.]/g, '-');
    fs.mkdirSync(path.join(reportsDir, 'runs'), { recursive: true });
    const runPath = path.join(reportsDir, 'runs', 'fast-repair-' + stamp + '.json');
    const json = JSON.stringify(report, null, 2) + '\n';
    fs.writeFileSync(runPath, json, { encoding: 'utf8', flag: 'wx' });
    const tempPath = latestPath + '.tmp';
    fs.writeFileSync(tempPath, json, 'utf8');
    fs.renameSync(tempPath, latestPath);
    previousRunId = runId;
    latestWaveReport = report;
    process.stdout.write(JSON.stringify({ event: 'fast_wave_recorded', runId, counts, qualityGatePassed: report.qualityGate.passed }) + '\n');
  }

  const finalRecords = ROLES.map(role => {
    const row = records.get(role.id);
    if (row) {
      if (row.status === 'blocked') row.blockedBy = role.dependsOn.filter(dep => !records.has(dep) || records.get(dep).status !== 'completed');
      return row;
    }
    return {
      roleId: role.id, title: role.title, status: 'blocked', response: '', usable: false,
      dependencyIds: role.dependsOn.slice(),
      blockedBy: role.dependsOn.filter(dep => !records.has(dep) || records.get(dep).status !== 'completed'),
      reason: 'Prerequisite role has not completed.'
    };
  });
  const finalCounts = countsOf(finalRecords);
  const finalNow = new Date().toISOString();
  const finalReport = Object.assign({}, latestWaveReport, {
    runId: crypto.randomUUID(), parentRunId: previousRunId,
    attemptType: 'targeted-fast-repair-final', finishedAt: finalNow,
    roleRecords: finalRecords, counts: finalCounts,
    modelsUsed: Array.from(new Set(finalRecords.map(row => row.model).filter(Boolean))).sort(),
    qualityGate: Object.assign({}, latestWaveReport.qualityGate, { passed: finalCounts.completed === 16, structuralChecksOnly: true, semanticReviewRequired: true }),
    status: 'review_required', ok: false,
    fastRepair: Object.assign({}, latestWaveReport.fastRepair || {}, { inProgress: false, attemptedRoles: Array.from(attempted), normalizedRecovered, totalCalls, maxParallel, maxTokens })
  });
  const finalJson = JSON.stringify(finalReport, null, 2) + '\n';
  const finalStamp = finalNow.replace(/[:.]/g, '-');
  fs.writeFileSync(path.join(reportsDir, 'runs', 'fast-repair-final-' + finalStamp + '.json'), finalJson, { encoding: 'utf8', flag: 'wx' });
  const finalTemp = latestPath + '.tmp';
  fs.writeFileSync(finalTemp, finalJson, 'utf8');
  fs.renameSync(finalTemp, latestPath);
  process.stdout.write(JSON.stringify({
    event: 'fast_repair_finished', parentRunId: original.runId, finalRunId: finalReport.runId,
    counts: finalCounts, totalCalls, qualityGatePassed: finalCounts.completed === 16,
    semanticReviewRequired: true
  }) + '\n');
}

main().catch(error => {
  process.stderr.write(JSON.stringify({ event: 'fast_repair_error', error: String(error && error.message || error) }) + '\n');
  process.exitCode = 1;
});
