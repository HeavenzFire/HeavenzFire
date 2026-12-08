'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { classifyChange } = require('./continuity-policy.cjs');

const stateDir = path.join(process.env.LOCALAPPDATA || os.homedir(), 'HeavenzFire', 'UnifiedField', 'state');
const ledger = process.env.HF_TASK_LEDGER || path.join(stateDir, 'agent-tasks.jsonl');
const output = process.env.HF_REFINER_PROPOSALS || path.join(stateDir, 'refinement-proposals-v2.jsonl');
const endpoint = process.env.HF_REFINER_ENDPOINT || process.env.HF_RUNTIME_URL || 'http://127.0.0.1:11801';
const model = process.env.HF_REFINER_MODEL || process.env.HF_LOCAL_MODEL || 'heavenzfire-qwen-0.5b';
const interval = Math.min(3600000, Math.max(1000, Number(process.env.HF_REFINER_INTERVAL_MS) || 1000));

function loopback(value) {
  const url = new URL(value);
  const allowed = ['127.0.0.1', 'localhost', '::1', '[::1]'];
  if (!['http:', 'https:'].includes(url.protocol) || !allowed.includes(url.hostname.toLowerCase()) || url.username || url.password) {
    throw new Error('refiner_requires_loopback_endpoint_without_credentials');
  }
  return url;
}

function latestReports(options = {}) {
  const taskLedger = options.ledger || ledger;
  const reportPath = options.reportPath || process.env.HF_REFINER_REPORT;
  const latest = new Map();
  if (fs.existsSync(taskLedger)) {
    if (fs.statSync(taskLedger).size > 32 * 1024 * 1024) throw new Error('task_ledger_over_32MiB');
    for (const line of fs.readFileSync(taskLedger, 'utf8').split(/\r?\n/)) {
      try {
        const row = JSON.parse(line);
        if (row && row.id && row.fieldReport && row.fieldReport.runId) latest.set(row.fieldReport.runId, row);
      } catch {}
    }
  }
  if (reportPath && fs.existsSync(reportPath)) {
    const reportText = fs.readFileSync(reportPath, 'utf8').replace(/^\uFEFF/, '');
    const report = JSON.parse(reportText);
    if (report && report.runId && Array.isArray(report.roleRecords) && !(report.fastRepair && report.fastRepair.inProgress === true)) {
      latest.set(report.runId, { id: 'standalone-report:' + report.runId, goal: report.goal || '', state: report.status === 'failed' ? 'failed' : 'review_required', updatedAt: report.finishedAt || report.startedAt || '', fieldReport: report });
    }
  }
  return Array.from(latest.values()).filter(row => row.state === 'review_required' || row.state === 'failed')
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

function processedRuns() {
  const set = new Set();
  if (!fs.existsSync(output)) return set;
  for (const line of fs.readFileSync(output, 'utf8').split(/\r?\n/)) {
    try { const row = JSON.parse(line); if (row.runId) set.add(row.runId); } catch {}
  }
  return set;
}

function priorCandidateDigests(filePath = output) {
  const set = new Set();
  if (!fs.existsSync(filePath)) return set;
  if (fs.statSync(filePath).size > 32 * 1024 * 1024) throw new Error('proposal_ledger_over_32MiB');
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    try {
      const row = JSON.parse(line);
      const digest = row.candidateDigest || (row.proposal ? crypto.createHash('sha256').update(JSON.stringify(row.proposal)).digest('hex') : null);
      if (digest) set.add(digest);
    } catch {}
  }
  return set;
}

function validateProposalAgainstEvidence(summary, proposal) {
  const failed = (summary.failedRoles || []).map(row => String(row.role || '').toLowerCase()).filter(Boolean);
  if (!failed.length) return { valid: false, reason: 'no_failed_role_evidence_to_anchor_candidate' };
  const changes = Array.isArray(proposal.proposed_changes) ? proposal.proposed_changes : [];
  const grounded = changes.some(change => {
    const target = String(change.target || '').toLowerCase();
    const body = String(change.change || '').toLowerCase();
    return failed.some(role => target.includes(role) || body.includes(role));
  });
  if (!grounded) return { valid: false, reason: 'candidate_does_not_name_a_failed_role' };
  const measurable = (proposal.success_metrics || []).some(metric =>
    /\b\d+\b/.test(String(metric)) && /from|to|baseline|latency|pass|increase|decrease|regression/i.test(String(metric))
  );
  if (!measurable) return { valid: false, reason: 'candidate_has_no_numeric_success_metric' };
  const testable = (proposal.regression_cases || []).some(test =>
    /role|requirement|evidence|specificity|negative|reject|contract/i.test(String(test))
  );
  if (!testable) return { valid: false, reason: 'candidate_has_no_role_specific_regression_case' };
  const goal = String(summary.goal || '').trim().toLowerCase();
  const onlyRepeatsGoal = changes.every(change =>
    String(change.change || '').trim().toLowerCase() === goal ||
    /^improve the continuous local breakthrough loop/i.test(String(change.change || '').trim())
  );
  if (onlyRepeatsGoal) return { valid: false, reason: 'candidate_repeats_goal_without_an_implementation_change' };
  return { valid: true, reason: 'grounded_in_failed_role_and_measurable_test' };
}

function summarize(task) {
  const report = task.fieldReport;
  const records = Array.isArray(report.roleRecords) ? report.roleRecords : [];
  return {
    taskId: task.id,
    runId: report.runId,
    goal: String(task.goal || '').slice(0, 500),
    model: report.model,
    endpoint: report.endpoint,
    counts: report.counts,
    qualityGate: report.qualityGate,
    economics: report.economics ? { wallDurationMs: report.economics.wallDurationMs, promptTokens: report.economics.promptTokens, completionTokens: report.economics.completionTokens } : {},
    failedRoles: records.filter(row => row.status === 'failed' || row.status === 'review_required' || (row.status === 'completed' && row.roleSpecificityPassed === false)).map(row => ({
      role: row.roleId,
      status: row.status,
      signalPassed: row.roleSignalPassed === true,
      specificityPassed: row.roleSpecificityPassed === true,
      response: String(row.response || '').slice(0, 120),
      unsupportedMetrics: row.unsupportedMetricClaims || []
    })),
    blockedRoles: records.filter(row => row.status === 'blocked').map(row => ({ role: row.roleId, blockedBy: row.blockedBy || [], reason: row.reason || '' }))
  };
}

function parseProposal(text) {
  const value = JSON.parse(String(text).trim().replace(/^\`\`\`json\s*/i, '').replace(/\s*\`\`\`$/, ''));
  const required = ['diagnosis', 'root_causes', 'proposed_changes', 'regression_cases', 'success_metrics', 'hold_conditions'];
  for (const key of required) if (!(key in value)) throw new Error('proposal_missing_' + key);
  if (typeof value.diagnosis !== 'string') throw new Error('proposal_schema_invalid_diagnosis');
  for (const key of ['root_causes', 'proposed_changes', 'regression_cases', 'success_metrics', 'hold_conditions']) {
    if (typeof value[key] === 'string') value[key] = [value[key]];
    else if (value[key] && typeof value[key] === 'object' && !Array.isArray(value[key]) && key === 'proposed_changes') value[key] = [value[key]];
    if (!Array.isArray(value[key])) throw new Error('proposal_schema_invalid_' + key);
  }
  if (value.proposed_changes.length > 5 || value.regression_cases.length > 8) throw new Error('proposal_exceeds_bounds');
  for (const change of value.proposed_changes) {
    if (!change || ['target', 'change', 'rationale', 'risk'].some(key => typeof change[key] !== 'string')) throw new Error('proposal_change_contract_invalid');
  }
  return value;
}

async function analyze(summary, modelOverride = model) {
  const base = loopback(endpoint);
  const evidence = {
    goal: summary.goal,
    counts: summary.counts,
    qualityGate: summary.qualityGate,
    failedRoles: (summary.failedRoles || []).slice(0, 3).map(row => ({ role: row.role, status: row.status, specificityPassed: row.specificityPassed, response: String(row.response || '').slice(0, 80) }))
  };
  const ollamaNative = base.port === '11434';
  const requestUrl = new URL(ollamaNative ? '/api/chat' : '/v1/chat/completions', base);
  const messages = [
    { role: 'system', content: 'Engineering research agent. Output one valid compact JSON object only. No markdown.' },
    { role: 'user', content: [
      'EVIDENCE:', JSON.stringify(evidence),
      'Analyze the evidence above; do not repeat or transform the evidence object.',
      'Propose one measurable engineering experiment. If evidence is insufficient, state that explicitly.',
      'Return exactly: diagnosis (string), root_causes (array), proposed_changes (one object with target/change/rationale/risk), regression_cases (array), success_metrics (array), hold_conditions (array).',
      'Include a falsifiable test and baseline metric. Keep each value concise and the JSON under 100 words.',
      'No edits, execution, invented evidence, weakened gates, or approval bypass. Output only the JSON object.'
    ].join('\n') }
  ];
  const proposalFormat = {
    type: 'object',
    properties: {
      diagnosis: { type: 'string' },
      root_causes: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 3 },
      proposed_changes: { type: 'array', minItems: 1, maxItems: 1, items: { type: 'object', properties: { target: { type: 'string' }, change: { type: 'string' }, rationale: { type: 'string' }, risk: { type: 'string' } }, required: ['target', 'change', 'rationale', 'risk'], additionalProperties: false } },
      regression_cases: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 3 },
      success_metrics: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 3 },
      hold_conditions: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 3 }
    },
    required: ['diagnosis', 'root_causes', 'proposed_changes', 'regression_cases', 'success_metrics', 'hold_conditions'],
    additionalProperties: false
  };
  const payload = ollamaNative
    ? { model: modelOverride, stream: false, keep_alive: '30m', format: proposalFormat, options: { temperature: 0, num_predict: 240 }, messages }
    : { model: modelOverride, stream: false, temperature: 0, max_tokens: 240, response_format: { type: 'json_object' }, messages };
  const response = await fetch(requestUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error('local_model_http_' + response.status + ':' + String(body.error || body.message || '').slice(0, 180));
  const content = ollamaNative ? body.message && body.message.content : body.choices && body.choices[0] && body.choices[0].message && body.choices[0].message.content;
  if (typeof content !== 'string' || !content.trim()) throw new Error('local_model_empty_response');
  try { return parseProposal(content); } catch (error) { error.rawModelResponse = content.slice(0, 3000); throw error; }
}

async function independentAnalyses(summary, roundIndex = 0) {
  const models = (process.env.HF_REFINER_MODELS || 'gemma3:1b,qwen2.5:0.5b').split(',').map(value => value.trim()).filter(Boolean).slice(0, 3);
  const selected = models[roundIndex % models.length];
  const [result] = await Promise.allSettled([analyze(summary, selected)]);
  const accepted = [result.status === 'fulfilled'
    ? { model: selected, proposal: result.value }
    : { model: selected, error: String(result.reason && result.reason.message || result.reason).slice(0, 240), responseSample: String(result.reason && result.reason.rawModelResponse || '').slice(0, 500) }];
  const winners = accepted.filter(row => row.proposal);
  return { primary: winners[0] || null, independent: accepted, agreement: winners.length ? 'single_rotating_model' : 'no_valid_model_proposal' };
}

function append(row) {
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const fd = fs.openSync(output, 'a');
  try { fs.writeSync(fd, JSON.stringify(row) + '\n'); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
}

function buildDeterministicProposal(summary) {
  const contracts = {
    researcher: 'Return supplied facts, assumptions, unknowns, and the exact evidence needed for each unknown.',
    requirements: 'Return requirement ID, measurable pass condition, failure condition, and verification method.',
    builder: 'Use only sixteen-role-orchestrator.cjs and sixteen-role-orchestrator.test.cjs; require FILE, PROPOSED CHANGE, DEPENDENCIES, and VERIFICATION fields, and never invent paths.',
    integrator: 'Return producer, consumer, interface contract, mismatch, and integration verification step.',
    'security-reviewer': 'Require ASSET, TRUST BOUNDARY, THREAT, IMPACT, MITIGATION, NEGATIVE TEST, and SOURCE_ASSERTED or RUNTIME_VERIFIED STATUS fields.',
    'adversarial-verifier': 'Return claim under test, counterexample, negative test, and falsifiable failure condition.',
    documentation: 'Return operator preconditions, numbered actions, expected output, recovery, and rollback.'
  };
  const failed = summary.failedRoles || [];
  const baseline = Number(summary.counts && summary.counts.completed) || Number(summary.qualityGate && summary.qualityGate.roleSpecificityCount) || 0;
  const proposed = failed.map(row => ({
    target: row.role + ' role prompt and output contract',
    change: contracts[row.role] || 'Require role-specific evidence, explicit unknowns, and a verifiable deliverable.',
    rationale: 'The latest run did not satisfy this role specificity gate.',
    risk: 'May increase prompt tokens; retain current quality gate and measure latency.'
  })).slice(0, 5);
  return {
    diagnosis: failed.length + ' role outputs failed structural specificity; the 16-role gate remains closed.',
    root_causes: failed.slice(0, 5).map(row => row.role + ': missing or weak role-specific deliverable signal.'),
    proposed_changes: proposed,
    regression_cases: [
      'Role must produce its own required deliverable, not generic advice.',
      'Missing evidence must remain UNKNOWN and must not be fabricated.',
      'All 16 roles must pass existing checks; no threshold reduction.'
    ],
    success_metrics: [
      'Role-specificity completion count increases from ' + baseline + ' to 16.',
      'No increase in unsupported claims, failures, or blocked dependencies.'
    ],
    hold_conditions: [
      'Do not auto-edit prompts, code, manifests, or runtime settings.',
      'Any security, reliability, or evidence regression blocks promotion.'
    ],
    continuity_policy: {
      routineChanges: 'human_approval_required',
      allowedAutonomousRecovery: ['retry_same_local_request', 'use_deterministic_fallback', 'restore_last_known_good_prompt', 'pause_refinement_cycle'],
      protectedControls: 'never_autonomously_modify'
    }
  };
}

async function cycle() {
  const done = processedRuns();
  let count = 0;
  for (const task of latestReports().slice(0, 1)) {
    const summary = summarize(task);
    if (done.has(summary.runId)) continue;
    let proposal = null;
    let error = null;
    let rawModelResponse = null;
    let analysisMode = 'rotating_local_model';
    let research = null;
    let proposalValidation = null;
    try {
      research = await independentAnalyses(summary, done.size);
      if (research.primary) {
        proposal = research.primary.proposal;
        proposalValidation = validateProposalAgainstEvidence(summary, proposal);
        if (!proposalValidation.valid) {
          error = 'model_proposal_rejected:' + proposalValidation.reason;
          proposal = buildDeterministicProposal(summary);
          analysisMode = 'deterministic_fallback';
        }
      } else {
        proposal = buildDeterministicProposal(summary);
        analysisMode = 'deterministic_fallback';
        error = research.independent.map(row => row.model + ': ' + (row.error || 'no proposal')).join(' | ').slice(0, 600);
      }
    } catch (e) {
      error = String(e.message || e).slice(0, 300);
      rawModelResponse = e.rawModelResponse || null;
      proposal = buildDeterministicProposal(summary);
      analysisMode = 'deterministic_fallback';
    }
    const candidateDigest = crypto.createHash('sha256').update(JSON.stringify(proposal)).digest('hex');
    const exactDuplicate = priorCandidateDigests().has(candidateDigest);
    const row = {
      schema: 'heavenzfire.breakthrough-candidate.v1',
      createdAt: new Date().toISOString(),
      taskId: summary.taskId,
      runId: summary.runId,
      sourceDigest: crypto.createHash('sha256').update(JSON.stringify(summary)).digest('hex'),
      candidateDigest,
      status: proposal ? 'candidate_hypothesis_requires_experiment' : 'analysis_failed',
      analysisMode, proposal, research, proposalValidation, error, rawModelResponse,
      novelty: { status: exactDuplicate ? 'exact_duplicate' : 'unverified', exactDuplicate, method: 'sha256_exact_match_only', requirement: 'Compare non-identical candidates against prior art before claiming novelty.' },
      viability: { status: 'untested', requirement: 'Prototype, baseline benchmark, regression suite, and resource profile required.' },
      execution: { prototypeCreated: false, filesChanged: [], promotionAllowed: false },
      changeAssessments: proposal ? proposal.proposed_changes.map(change => ({ target: change.target, ...classifyChange(change.change) })) : [],
      continuityPolicy: {
        routineChangesRequireApproval: true,
        autonomousRecoveryScope: 'preapproved_local_recovery_only',
        codeMutationAllowed: false,
        policyMutationAllowed: false,
        networkExpansionAllowed: false,
        evidenceDeletionAllowed: false,
        approvalBypassAllowed: false
      },
      automaticChangesApplied: 0
    };
    append(row);
    process.stdout.write(JSON.stringify({ event: 'refinement_recorded', runId: row.runId, status: row.status, automaticChangesApplied: 0 }) + '\n');
    count += 1;
  }
  return count;
}

async function main() {
  loopback(endpoint);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const lock = output + '.lock';
  const lockFd = fs.openSync(lock, 'wx');
  fs.writeSync(lockFd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
  let stopping = false;
  process.on('SIGINT', () => { stopping = true; });
  process.on('SIGTERM', () => { stopping = true; });
  process.stdout.write(JSON.stringify({ event: 'refiner_started', endpoint, model, intervalMs: interval, autoApply: false }) + '\n');
  try {
    do {
      await cycle();
      if (process.argv.includes('--once') || stopping) break;
      await new Promise(resolve => setTimeout(resolve, interval));
    } while (!stopping);
  } finally {
    fs.closeSync(lockFd);
    fs.unlinkSync(lock);
    process.stdout.write(JSON.stringify({ event: 'refiner_stopped' }) + '\n');
  }
}

if (require.main === module) main().catch(error => {
  process.stderr.write(JSON.stringify({ event: 'refiner_error', error: String(error.message || error) }) + '\n');
  process.exitCode = 1;
});

module.exports = { loopback, latestReports, priorCandidateDigests, validateProposalAgainstEvidence, summarize, parseProposal, buildDeterministicProposal, cycle };
