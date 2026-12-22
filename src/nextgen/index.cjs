'use strict';
const http = require('node:http');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const { createHash } = require('node:crypto');
const Consensus = require('../consensus/index.cjs');
const { createEinsteinAvatarRig } = require('../../UnifiedField/Personas/EinsteinAvatar/einstein-avatar-rig.cjs');

const REPOSITORY = 'HeavenzFire/HeavenzFire';
const LANE2 = Object.freeze({
  sourceBranch: 'feat/quantum-output-recreation-zachary-dakota-hulse',
  sourceCommit: 'eac75fe7da731845b34460017d138119aeb76b6b',
  resultsPath: 'UnifiedField/QuantumLab/recreation_2026_12_19/scaling_results.json',
  resultsBlobSha: '112e295ff1c2e2e3aa7fb46d921ae6a0e73f595e',
  status: 'initial-screen-complete-confirmatory-not-run',
  executions: 45, plannedRows: 45, nValues: [8, 12, 16, 20, 24],
  seeds: [11, 22, 33],
  families: ['council_consensus', 'topology_mapping', 'parameter_search'],
  ternary: { ALLOW: 0, ABSTAIN: 3, DENY: 42 },
  heuristicExactOptimumHits: 45,
  candidateSlowerThanHeuristicRows: 43,
  candidateSlowerThanExactRows: 45,
  medianCandidateToHeuristicRuntimeRatio: 2.614933,
  medianCandidateToExactRuntimeRatio: 17.079818,
  n12: { rows: 9, candidateExactOptimumHits: 0, heuristicExactOptimumHits: 9 },
  confirmatorySeedsRequiredPerCell: 30,
  hardwareExecutions: 0,
  verdict: 'quantum_advantage_not_demonstrated'
});
const sha256 = value => createHash('sha256').update(value).digest('hex');
const isoNow = () => new Date().toISOString();

function createEmbodiedCouncil({ actor = 'system', clock = isoNow } = {}) {
  const rig = createEinsteinAvatarRig();
  const persona = Object.freeze({
    personaId: 'einstein-inspired-ai-persona',
    personaType: 'AI persona inspired by documented scientific work',
    identityBoundary: 'not Albert Einstein; no Einstein voice imitation',
    actor, presence: { state: 'registered', transport: 'in-process', observedAt: clock() },
    allowedActions: ['hand_gesture', 'joint_rotation', 'face_channel', 'neutral_pose'],
    bodyType: 'skeletal-pose-data-model', body: rig.getState()
  });
  const events = [];
  let failures = 0;
  function executeAction(action) {
    if (!action || typeof action !== 'object' || typeof action.actionType !== 'string') {
      failures += 1;
      throw new TypeError('actionType required');
    }
    const input = { ...action };
    try {
      let state;
      if (action.actionType === 'hand_gesture') state = rig.setHandGesture(action.side || 'R', action.gesture);
      else if (action.actionType === 'joint_rotation') state = rig.setJointRotation(action.joint, action.rotation);
      else if (action.actionType === 'face_channel') state = rig.setFaceChannel(action.channel, action.value);
      else if (action.actionType === 'neutral_pose') state = rig.setNeutralReadyPose();
      else throw new RangeError('unsupported actionType');
      const event = Object.freeze({
        actionId: 'body-action-' + String(events.length + 1).padStart(6, '0'),
        personaId: persona.personaId, actor, timestamp: clock(), input, success: true,
        bodyStateSha256: sha256(JSON.stringify(state))
      });
      events.push(event);
      return { event, state };
    } catch (error) {
      failures += 1;
      const event = Object.freeze({
        actionId: 'body-action-' + String(events.length + failures + 1).padStart(6, '0'),
        personaId: persona.personaId, actor, timestamp: clock(), input,
        success: false, error: error.message
      });
      events.push(event);
      throw error;
    }
  }
  return Object.freeze({
    listPersonas: () => [persona], executeAction,
    getMetrics: () => ({
      personas: 1, bodies: 1, articulatedJointsPerBody: persona.body.skeleton.count,
      actions: events.length, successfulActions: events.filter(x => x.success).length, failures
    }),
    getEvents: () => events.slice()
  });
}

function runConsensusMeasurement({ reviewerCount = 768, dissentCount = 0, clock = isoNow } = {}) {
  if (!Number.isInteger(reviewerCount) || reviewerCount < 2 || reviewerCount > 2048) {
    throw new RangeError('reviewerCount must be an integer in [2,2048]');
  }
  if (!Number.isInteger(dissentCount) || dissentCount < 0 || dissentCount > reviewerCount) {
    throw new RangeError('dissentCount must be an integer in [0,reviewerCount]');
  }
  const started = performance.now();
  const proposal = Consensus.createProposal({
    taskId: 'nextgen-consensus-throughput-fixture', proposerId: 'nextgen-benchmark-builder',
    createdAt: clock(), candidate: { revision: 'emulation-fixture-v1', sha256: 'a'.repeat(64) },
    claims: [{ id: 'fixture-integrity',
      statement: 'All synthetic review records bind to the same immutable candidate.',
      evidenceRefs: ['fixture://candidate-sha256', 'fixture://review-generator'] }]
  });
  const reviews = Array.from({ length: reviewerCount }, (_, index) => {
    const dissent = index < dissentCount;
    const reviewerId = 'synthetic-reviewer-' + String(index + 1).padStart(4, '0');
    return Consensus.createReview(proposal, {
      reviewerId, executionId: 'synthetic-execution-' + index,
      isolationId: 'synthetic-isolation-' + index, independenceAttested: true,
      candidateSha256: proposal.candidate.sha256,
      verdict: dissent ? Consensus.VERDICT.ABSTAIN : Consensus.VERDICT.ACCEPT,
      claimResults: [{ claimId: 'fixture-integrity',
        verdict: dissent ? Consensus.VERDICT.ABSTAIN : Consensus.VERDICT.ACCEPT,
        evidenceRefs: ['fixture://review/' + index],
        rationale: dissent ? 'Injected dissent fixture.' : 'Synthetic fixture review.' }],
      gates: { tests_pass: true, security_review_pass: true, evidence_complete: true, reproducible: true, fresh: true },
      evidenceRefs: ['fixture://review/' + index],
      rationale: dissent ? 'Injected dissent fixture.' : 'Synthetic throughput fixture.',
      createdAt: clock()
    });
  });
  const decision = Consensus.evaluateConsensus(proposal, reviews, { requiredReviewers: reviewerCount });
  const seconds = (performance.now() - started) / 1000;
  return {
    protocol: Consensus.PROTOCOL, executionMode: 'classical consensus-engine throughput emulation',
    reviewerRecords: reviews.length, liveModelMinds: 0, independentModelProvidersVerified: false,
    rounds: 1, dissent: dissentCount, decision: decision.label, decisionCode: decision.decision,
    decisionReason: decision.code, seconds, targetSeconds: 0.44, targetMet: seconds <= 0.44,
    decisionSha256: decision.decisionSha256,
    limitation: 'Synthetic reviewer records measure engine throughput only; they are not 768 live or independent AI minds.'
  };
}

function createProvenanceLedger({ repository = REPOSITORY, branch, commit, actor, prUrl = null, runUrl = null, clock = isoNow } = {}) {
  if (!branch || !/^[a-f0-9]{40}$/i.test(commit || '') || !actor) {
    throw new TypeError('branch, 40-character commit SHA, and actor are required');
  }
  const records = [];
  function append({ eventType, inputs, outputSha256, timestamp = clock() }) {
    if (!eventType || !inputs || !/^[a-f0-9]{64}$/i.test(outputSha256 || '')) {
      throw new TypeError('eventType, inputs, and output SHA-256 are required');
    }
    const body = {
      sequence: records.length + 1,
      previousSha256: records.length ? records[records.length - 1].recordSha256 : '0'.repeat(64),
      repository, branch, commit, actor, timestamp, eventType, inputs,
      inputSha256: sha256(JSON.stringify(inputs)), outputSha256, prUrl, runUrl
    };
    const required = ['repository', 'branch', 'commit', 'actor', 'timestamp', 'eventType',
      'inputs', 'inputSha256', 'outputSha256', 'prUrl', 'runUrl'];
    const missing = required.filter(key => body[key] === null || body[key] === undefined || body[key] === '');
    const recordBody = { ...body, complete: missing.length === 0, missing };
    const record = Object.freeze({ ...recordBody, recordSha256: sha256(JSON.stringify(recordBody)) });
    records.push(record);
    return record;
  }
  function verify() {
    let previous = '0'.repeat(64);
    for (let index = 0; index < records.length; index += 1) {
      const { recordSha256, ...body } = records[index];
      if (body.sequence !== index + 1 || body.previousSha256 !== previous ||
          sha256(JSON.stringify(body)) !== recordSha256) return { valid: false, checked: index + 1 };
      previous = recordSha256;
    }
    return { valid: true, checked: records.length, headSha256: previous };
  }
  return Object.freeze({
    append, list: () => records.slice(), verify,
    coverage: () => {
      const total = records.length;
      const complete = records.filter(record => record.complete).length;
      return { complete, total, percent: total ? (complete / total) * 100 : 0 };
    }
  });
}

function runPbpkEmulation({ python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
  durationH = 0.1, dtH = 0.01 } = {}) {
  const script = path.resolve(__dirname, '../../services/next-generation/pbpk_adapter.py');
  const result = spawnSync(python, [script, '--duration-h', String(durationH), '--dt-h', String(dtH)], {
    cwd: path.resolve(__dirname, '../..'), encoding: 'utf8', timeout: 30000, maxBuffer: 2 * 1024 * 1024
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('PBPK adapter failed: ' + (result.stderr || result.stdout).trim());
  return JSON.parse(result.stdout);
}

function createServer({ actor = 'nextgen-service', branch = 'unknown', commit = '0'.repeat(40),
  prUrl = null, runUrl = null, python } = {}) {
  const refMatch = (process.env.GITHUB_REF || '').match(/^refs\/pull\/(\d+)\/merge$/);
  const effectiveBranch = branch === 'unknown'
    ? (process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF_NAME || branch) : branch;
  const effectiveCommit = commit === '0'.repeat(40) ? (process.env.GITHUB_SHA || commit) : commit;
  const effectivePrUrl = prUrl || process.env.HF_PR_URL ||
    (refMatch ? 'https://github.com/' + (process.env.GITHUB_REPOSITORY || REPOSITORY) + '/pull/' + refMatch[1] : null);
  const effectiveRunUrl = runUrl || (process.env.GITHUB_RUN_ID
    ? 'https://github.com/' + (process.env.GITHUB_REPOSITORY || REPOSITORY) + '/actions/runs/' + process.env.GITHUB_RUN_ID
    : null);
  const embodied = createEmbodiedCouncil({ actor });
  const ledger = createProvenanceLedger({ branch: effectiveBranch, commit: effectiveCommit, actor,
    prUrl: effectivePrUrl, runUrl: effectiveRunUrl });
  const server = http.createServer(async (request, response) => {
    const send = (status, value) => {
      response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify(value));
    };
    try {
      if (request.method === 'GET' && request.url === '/health') {
        return send(200, { status: 'ok', service: 'next-generation', model: 'EMULATION_NOT_SIMULATION' });
      }
      if (request.method === 'GET' && request.url === '/v1/personas') {
        return send(200, { personas: embodied.listPersonas(), metrics: embodied.getMetrics() });
      }
      if (request.method === 'POST' && request.url === '/v1/personas/einstein-inspired-ai-persona/actions') {
        let raw = '';
        for await (const chunk of request) {
          raw += chunk;
          if (raw.length > 16384) throw new Error('request body exceeds 16 KiB');
        }
        const action = JSON.parse(raw || '{}');
        try {
          const executed = embodied.executeAction(action);
          const record = ledger.append({ eventType: 'EMBODIED_ACTION_EXECUTED',
            inputs: { actionId: executed.event.actionId, action: executed.event.input },
            outputSha256: executed.event.bodyStateSha256 });
          return send(200, { ...executed, metrics: embodied.getMetrics(), provenance: record,
            provenanceCoverage: ledger.coverage() });
        } catch (error) {
          const outputSha256 = sha256(error.message);
          const record = ledger.append({ eventType: 'EMBODIED_ACTION_FAILED',
            inputs: { action, error: error.message }, outputSha256 });
          return send(422, { error: error.message, metrics: embodied.getMetrics(),
            provenance: record, provenanceCoverage: ledger.coverage() });
        }
      }
      if (request.method === 'GET' && request.url === '/v1/quantum/status') {
        return send(200, { ...LANE2, sourceRepository: REPOSITORY, executionMode: 'classical exact-statevector emulation' });
      }
      if (request.method === 'POST' && request.url === '/v1/council/measure') {
        const measured = runConsensusMeasurement();
        const record = ledger.append({ eventType: 'CONSENSUS_THROUGHPUT_MEASURED',
          inputs: { reviewerRecords: measured.reviewerRecords, dissent: measured.dissent },
          outputSha256: measured.decisionSha256 });
        return send(200, { ...measured, provenance: record, provenanceCoverage: ledger.coverage() });
      }
      if (request.method === 'POST' && request.url === '/v1/pbpk/emulate') {
        const output = runPbpkEmulation({ python });
        const record = ledger.append({ eventType: 'PBPK_EMULATION_EXECUTED',
          inputs: { durationH: output.duration_h, dtH: output.dt_h, model: output.model },
          outputSha256: output.output_sha256 });
        return send(200, { ...output, provenance: record, provenanceCoverage: ledger.coverage() });
      }
      return send(404, { error: 'not_found' });
    } catch (error) {
      return send(500, { error: error.message });
    }
  });
  return { server, embodied, ledger };
}
module.exports = { LANE2, createEmbodiedCouncil, runConsensusMeasurement, createProvenanceLedger, runPbpkEmulation, createServer };
