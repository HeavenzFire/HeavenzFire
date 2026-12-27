'use strict';

// Bounded, local, classical-hardware emulation harness for the embodied council.
// CI timing contract: three independently seeded full 768-seat runs.
// Emulated perspectives are never counted as independent reviews or votes.
const path = require('node:path');
const fs = require('node:fs');
const { performance } = require('node:perf_hooks');
const { CouncilChamber } = require('./index.cjs');
const { SEED_PERSONAS, seedPersona } = require('./personas.cjs');
const { createAvatarBody, SENSOR_TYPES } = require('../../UnifiedField/AvatarBody/avatar-body.cjs');
const Consensus = require('../consensus/index.cjs');

const OWNER_ID = 'Zachary Dakota Hulse';
const DEFAULT_MIND_COUNT = 768;
const MAX_MIND_COUNT = 768;
const POSITIONS = Object.freeze(['support', 'oppose', 'abstain']);

function resolveProvenanceContext(overrides = {}) {
  let event = {};
  try {
    if (process.env.GITHUB_EVENT_PATH) {
      event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
    }
  } catch { event = {}; }
  const repository = process.env.GITHUB_REPOSITORY || overrides.repository || null;
  const server = process.env.GITHUB_SERVER_URL || 'https://github.com';
  const pullRequest = Number(event.pull_request?.number || process.env.CO_COUNCIL_PR_NUMBER ||
    overrides.pullRequest || 0) || null;
  const sourceCommit = event.pull_request?.head?.sha || process.env.GITHUB_SHA || overrides.sourceCommit || null;
  const baseCommit = event.pull_request?.base?.sha || overrides.baseCommit || null;
  const workflowRunId = process.env.GITHUB_RUN_ID || overrides.workflowRunId || null;
  const pullRequestUrl = overrides.pullRequestUrl ||
    (repository && pullRequest ? server + '/' + repository + '/pull/' + pullRequest : null);
  const workflowRunUrl = overrides.workflowRunUrl ||
    (repository && workflowRunId ? server + '/' + repository + '/actions/runs/' + workflowRunId : null);
  return { repository, sourceCommit, baseCommit, pullRequest, pullRequestUrl, workflowRunId, workflowRunUrl };
}

function makeProvenanceRecord(record, sequence, previousSha256) {
  const value = {
    ...record,
    sequence,
    previousSha256
  };
  delete value.provenanceSha256;
  value.provenanceSha256 = Consensus.sha256(value);
  return value;
}

function runEmbodiedCouncil(options = {}) {
  const mindCount = options.mindCount === undefined ? DEFAULT_MIND_COUNT : options.mindCount;
  if (!Number.isSafeInteger(mindCount) || mindCount < 1 || mindCount > MAX_MIND_COUNT) {
    throw new RangeError('mind_count_must_be_between_1_and_768');
  }
  const seed = Number.isSafeInteger(options.seed) ? options.seed : 20261219;
  const provenanceContext = resolveProvenanceContext(options.provenanceContext || {});
  const archetypes = SEED_PERSONAS.filter(persona => persona.personaStatus !== 'living');
  if (!archetypes.length) throw new Error('no_consent_eligible_emulation_archetypes');
  const excludedLivingPersonas = SEED_PERSONAS.filter(persona => persona.personaStatus === 'living').map(persona => persona.id);
  const started = performance.now();
  let actionsAttempted = 0;
  let actionsExecuted = 0;
  const failures = [];
  const policyDenials = [];
  const bodyRecords = [];
  const voteProvenance = [];
  const actionProvenance = [];
  const room = new CouncilChamber({ ownerId: OWNER_ID, now: () => new Date().toISOString() });
  const proposalId = 'embodied-council-' + seed + '-' + mindCount;
  const candidateSha256 = Consensus.sha256({ schema: 'HF-COUNCIL-EMULATION-CANDIDATE/1', seed, mindCount });
  const proposal = Consensus.createProposal({
    taskId: proposalId,
    proposerId: OWNER_ID,
    createdAt: new Date().toISOString(),
    candidate: { revision: 'emulation-run:' + seed, sha256: candidateSha256 },
    claims: [{
      id: 'body-actions-recorded',
      statement: 'Each emulated seat has a body-state record and a bounded action trace.',
      evidenceRefs: ['council-run:' + proposalId]
    }]
  });
  room.propose(OWNER_ID, proposalId, proposal.claims[0].statement);

  for (let index = 0; index < mindCount; index += 1) {
    const seat = index + 1;
    const archetype = archetypes[(index + seed) % archetypes.length];
    const mindId = 'emulated-seat-' + String(seat).padStart(4, '0');
    const persona = seedPersona(archetype.id);
    persona.id = mindId;
    persona.name = archetype.name + ' — emulated seat ' + seat;
    persona.provenanceStatus = persona.provenanceStatus || 'imagined-constructed';
    persona.provenanceRefs = [...(persona.provenanceRefs || [])];
    persona.voiceRef = null;
    persona.avatarRef = null;
    room.setMindPermission(OWNER_ID, mindId, true);
    room.addMind(OWNER_ID, persona);

    const body = createAvatarBody({ avatarId: mindId });
    const observationInput = {
      sensorId: 'council-fixture.environment',
      type: 'environment',
      data: { fixture: 'council-body-v1', seat, archetypeId: archetype.id, seed }
    };
    const perception = body.observe(observationInput);
    actionsAttempted += 1;
    if (perception.ok) actionsExecuted += 1;
    else failures.push({ mindId, action: 'observe', error: perception.error });
    actionProvenance.push({
      actorId: mindId, personaId: archetype.id, timestamp: perception.observation?.receivedAt || new Date().toISOString(),
      action: 'observe', inputs: observationInput, inputsSha256: Consensus.sha256(observationInput),
      outcome: { ok: perception.ok, observationId: perception.observation?.id || null, error: perception.error || null },
      outcomeSha256: Consensus.sha256({ ok: perception.ok, observationId: perception.observation?.id || null, error: perception.error || null }),
      ...provenanceContext
    });

    const movementInput = {
      delta: { x: 0.1, y: 0, z: 0 },
      source: 'council-emulation-harness'
    };
    const motion = body.move(movementInput);
    actionsAttempted += 1;
    if (motion.ok) actionsExecuted += 1;
    else if (motion.error === 'policy_deny' || motion.error === 'policy_abstain') policyDenials.push({ mindId, action: 'move', error: motion.error, reason: motion.reason || null });
    else failures.push({ mindId, action: 'move', error: motion.error });
    actionProvenance.push({
      actorId: mindId, personaId: archetype.id, timestamp: new Date().toISOString(),
      action: 'move', inputs: movementInput, inputsSha256: Consensus.sha256(movementInput),
      outcome: { ok: motion.ok, pose: motion.state?.pose || null, error: motion.error || null },
      outcomeSha256: Consensus.sha256({ ok: motion.ok, pose: motion.state?.pose || null, error: motion.error || null }),
      ...provenanceContext
    });

    const rawBodyState = body.getState();
    const embodiedState = {
      schema: 'heavenzfire.council-embodied-state.v1',
      presence: { status: 'present-in-emulation-room', roomId: 'council-chamber-zdh' },
      senses: {
        supported: [...SENSOR_TYPES],
        observations: body.getObservations(1),
        hardware: rawBodyState.hardware
      },
      actionSurface: {
        mode: 'virtual-only',
        available: ['observe', 'move'],
        physicalActuationEnabled: false,
        lastAction: rawBodyState.motion.lastAction
      },
      pose: rawBodyState.pose,
      memory: {
        scope: 'in-process-run',
        eventCount: body.getEvents().length,
        eventSequence: body.getEvents().map(event => event.sequence),
        persistence: 'not-persistent'
      },
      provenance: {
        archetypeId: archetype.id,
        personaStatus: persona.personaStatus,
        provenanceStatus: persona.provenanceStatus,
        provenanceRefs: persona.provenanceRefs
      }
    };
    room.bindBody(OWNER_ID, mindId, embodiedState);
    const binding = room.bodyState(mindId);
    bodyRecords.push({
      actorId: OWNER_ID,
      personaId: archetype.id,
      timestamp: new Date().toISOString(),
      inputsSha256: Consensus.sha256({ observationInput, movementInput }),
      outcomeSha256: Consensus.sha256(binding.state),
      ...provenanceContext,
      mindId,
      archetypeId: archetype.id,
      personaStatus: persona.personaStatus,
      presence: binding.state.presence,
      senses: binding.state.senses.supported,
      observationCount: binding.state.senses.observations.length,
      actionSurface: binding.state.actionSurface,
      memory: binding.state.memory,
      bodyStateSha256: Consensus.sha256(binding.state),
      bodyEventCount: body.getEvents().length,
      bodyActionCount: (perception.ok ? 1 : 0) + (motion.ok ? 1 : 0)
    });

    const position = POSITIONS[(index + seed) % POSITIONS.length];
    const voteRecord = {
      actorId: mindId,
      personaId: archetype.id,
      timestamp: new Date().toISOString(),
      inputsSha256: Consensus.sha256({ proposalId, position: POSITIONS[(index + seed) % POSITIONS.length] }),
      outcomeSha256: Consensus.sha256({ position: POSITIONS[(index + seed) % POSITIONS.length], countedAsIndependentVote: false }),
      ...provenanceContext,
      voteId: 'perspective-' + String(seat).padStart(4, '0'),
      mindId,
      archetypeId: archetype.id,
      personaStatus: persona.personaStatus,
      provenanceStatus: persona.provenanceStatus,
      provenanceRefs: persona.provenanceRefs,
      bodyStateSha256: bodyRecords[bodyRecords.length - 1].bodyStateSha256,
      position,
      countedAsIndependentVote: false,
      classification: 'emulated-perspective-not-independent-review'
    };
    room.publish(mindId, OWNER_ID, 'vote-provenance', voteRecord);
    room.votePerspective(mindId, proposalId, position, 'Deterministic emulation perspective; not an independent human or model review.');
    actionsAttempted += 1;
    actionsExecuted += 1;
    const perspectiveInput = { proposalId, position, countedAsIndependentVote: false };
    const perspectiveOutcome = { voteId: voteRecord.voteId, dispatched: true, countedAsIndependentVote: false };
    actionProvenance.push({
      actorId: mindId, personaId: archetype.id, timestamp: new Date().toISOString(),
      action: 'publish-emulated-perspective', inputs: perspectiveInput,
      inputsSha256: Consensus.sha256(perspectiveInput), outcome: perspectiveOutcome,
      outcomeSha256: Consensus.sha256(perspectiveOutcome), ...provenanceContext
    });
    voteProvenance.push(voteRecord);
  }

  const decision = Consensus.evaluateConsensus(proposal, [], { requiredReviewers: 2 });
  room.ownerDecision(OWNER_ID, proposalId, decision.label,
    'No independent reviews were supplied. Emulated perspectives are not independent votes; preserve dissent and abstain.');
  const ledger = room.verifyLedger();
  const positions = Object.fromEntries(POSITIONS.map(position => [
    position, voteProvenance.filter(vote => vote.position === position).length
  ]));
  const dissentCount = voteProvenance.filter(vote => vote.position !== 'support').length;
  const decisionProvenance = {
    actorId: 'consensus-engine',
    personaId: 'consensus-engine',
    timestamp: new Date().toISOString(),
    action: 'evaluate-consensus',
    inputs: { proposalId, candidateSha256, independentReviewCount: decision.reviewRecords.length },
    inputsSha256: Consensus.sha256({ proposalId, candidateSha256, independentReviewCount: decision.reviewRecords.length }),
    outcome: { decision: decision.label, code: decision.code, decisionSha256: decision.decisionSha256 },
    outcomeSha256: Consensus.sha256({ decision: decision.label, code: decision.code, decisionSha256: decision.decisionSha256 }),
    ...provenanceContext
  };
  const allProvenanceRecords = [
    ...bodyRecords.map(record => Object.assign(record, { action: 'body-instantiated' })),
    ...actionProvenance,
    ...voteProvenance,
    decisionProvenance
  ];
  let previousProvenanceSha256 = '0'.repeat(64);
  for (let index = 0; index < allProvenanceRecords.length; index += 1) {
    const record = makeProvenanceRecord(allProvenanceRecords[index], index + 1, previousProvenanceSha256);
    Object.assign(allProvenanceRecords[index], record);
    previousProvenanceSha256 = record.provenanceSha256;
  }
  const completeProvenanceCount = allProvenanceRecords.filter(record =>
    Boolean(record.actorId && record.personaId && record.timestamp && record.inputsSha256 &&
      record.sourceCommit && record.pullRequestUrl && record.workflowRunUrl && record.provenanceSha256)
  ).length;
  const provenanceCoveragePercent = allProvenanceRecords.length
    ? (completeProvenanceCount / allProvenanceRecords.length) * 100
    : 0;
  const elapsedMs = performance.now() - started;
  const report = {
    schema: 'heavenzfire.embodied-council-run.v1',
    runId: proposalId,
    seed,
    hardwareMode: 'classical-hardware-emulation',
    mindCount,
    archetypeCount: archetypes.length,
    archetypeIds: archetypes.map(persona => persona.id),
    excludedLivingPersonas,
    bodiesInstantiated: bodyRecords.length,
    actionsAttempted,
    actionsExecuted,
    policyDenials,
    policyDenialCount: policyDenials.length,
    failures,
    failureCount: failures.length,
    rounds: 1,
    seconds: elapsedMs / 1000,
    durationMs: elapsedMs,
    positionCounts: positions,
    dissentCount,
    independentReviewCount: decision.reviewRecords.length,
    independentReviewsRequired: 2,
    finalDecision: decision.label,
    consensusCode: decision.code,
    decisionSha256: decision.decisionSha256,
    provenanceRecordCount: allProvenanceRecords.length,
    completeProvenanceCount,
    incompleteProvenanceCount: allProvenanceRecords.length - completeProvenanceCount,
    provenanceCoveragePercent,
    provenanceChainHeadSha256: previousProvenanceSha256,
    provenanceRecordsSha256: Consensus.sha256(allProvenanceRecords.map(record => record.provenanceSha256)),
    provenanceContext,
    bodyRecords,
    actionProvenance,
    voteProvenance,
    decisionProvenance,
    ledger: { ok: ledger.ok, count: room.ledger.length, headSha256: room.ledger.at(-1)?.hash || null },
    privacy: { networkCalls: 0, telemetry: 0, externalPersistence: 0, physicalActuation: false }
  };
  return report;
}

function main(argv) {
  const reportIndex = argv.indexOf('--report');
  const repeatIndex = argv.indexOf('--repeat');
  const repeatCount = repeatIndex >= 0 ? Number(argv[repeatIndex + 1]) : 3;
  if (!Number.isSafeInteger(repeatCount) || repeatCount < 2 || repeatCount > 5) {
    throw new RangeError('repeat_count_must_be_between_2_and_5');
  }
  const runs = [];
  for (let index = 0; index < repeatCount; index += 1) {
    runs.push(runEmbodiedCouncil({ seed: 20261219 + index }));
  }
  const durations = runs.map(run => run.seconds);
  const sorted = [...durations].sort((a, b) => a - b);
  const timing = {
    samplesSeconds: durations,
    minSeconds: sorted[0],
    medianSeconds: sorted[Math.floor(sorted.length / 2)],
    maxSeconds: sorted[sorted.length - 1],
    meanSeconds: durations.reduce((sum, value) => sum + value, 0) / durations.length
  };
  const report = {
    schema: 'heavenzfire.embodied-council-repeat-report.v1',
    repeatCount,
    mindCountPerRun: DEFAULT_MIND_COUNT,
    totalMindRuns: repeatCount * DEFAULT_MIND_COUNT,
    timing,
    runs
  };
  if (reportIndex >= 0 && argv[reportIndex + 1]) {
    fs.writeFileSync(path.resolve(argv[reportIndex + 1]), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  }
  const summaries = runs.map(run => {
    const { bodyRecords, actionProvenance, voteProvenance, decisionProvenance, ...summary } = run;
    return summary;
  });
  process.stdout.write(JSON.stringify({ ...report, runs: summaries }, null, 2) + '\n');
}
if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) { process.stderr.write(String(error.stack || error) + '\n'); process.exitCode = 1; }
}
module.exports = { runEmbodiedCouncil, DEFAULT_MIND_COUNT, MAX_MIND_COUNT };
