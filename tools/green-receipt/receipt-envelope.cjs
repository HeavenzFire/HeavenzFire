'use strict';
const crypto = require('node:crypto');

const HASH_RE = /^[a-f0-9]{64}$/;
const COMMIT_RE = /^[a-f0-9]{40}$/;
const REQUIRED_GATES = ['consensus', 'inferenceThroughput', 'swarmLifecycle', 'controlCharacters', 'tests', 'macos'];

function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}
function digest(value) {
  return crypto.createHash('sha256').update(stable(value), 'utf8').digest('hex');
}
function gate(name, metric, passed, gap = false) {
  return { name, status: gap ? 'gap' : passed ? 'pass' : 'fail', metric: gap ? null : metric };
}
function createReceiptEnvelope(input) {
  if (!input || typeof input !== 'object') throw new TypeError('receipt envelope input is required');
  const { commitSha, environment, testGroups, timestamp, runnerId } = input;
  if (typeof commitSha !== 'string' || !COMMIT_RE.test(commitSha)) throw new TypeError('commitSha must be 40 lowercase hexadecimal characters');
  if (!environment || typeof environment !== 'object' || Array.isArray(environment)) throw new TypeError('environment must be an object');
  if (!Array.isArray(testGroups) || testGroups.length === 0) throw new TypeError('testGroups must be a non-empty array');
  if (typeof timestamp !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(timestamp) || new Date(timestamp).toISOString() !== timestamp) throw new TypeError('timestamp must be canonical UTC ISO-8601');
  if (typeof runnerId !== 'string' || !runnerId.trim() || runnerId.length > 128 || /[\u0000-\u001f\u007f]/.test(runnerId)) throw new TypeError('runnerId is invalid');

  const consensusRatio = input.consensusRatio;
  const inferenceThroughput = input.inferenceThroughput;
  const swarmLifecycleStatus = input.swarmLifecycleStatus;
  const swarmLifecycleMetric = input.swarmLifecycleMetric;
  const swarmLifecycleGap = swarmLifecycleStatus === 'GAP';
  const macosEvidence = input.macosEvidence;
  const macosPassed = !!macosEvidence && macosEvidence.status === 'PASS' && macosEvidence.headSha === (input.testedHead || commitSha) && Number.isSafeInteger(macosEvidence.runId) && macosEvidence.runId > 0 && macosEvidence.node22 === 'PASS' && macosEvidence.node24 === 'PASS';
  const exactEntryPointLifecycle = !!swarmLifecycleMetric && swarmLifecycleMetric.source === 'exact-entrypoint-kill-restart' &&
    swarmLifecycleMetric.completedDots === 10000 && swarmLifecycleMetric.uniqueDots === 10000 &&
    Number.isSafeInteger(swarmLifecycleMetric.launchWorkers) && swarmLifecycleMetric.launchWorkers >= 128 &&
    swarmLifecycleMetric.launchDots === 10000 && swarmLifecycleMetric.launchCompleted === 10000 &&
    swarmLifecycleMetric.launchUniqueReceipts === 10000 && swarmLifecycleMetric.launchVerifiedReceipts === 10000 &&
    Number.isSafeInteger(swarmLifecycleMetric.killCount) && swarmLifecycleMetric.killCount > 0 &&
    Number.isSafeInteger(swarmLifecycleMetric.recoveries) && swarmLifecycleMetric.recoveries > 0 &&
    HASH_RE.test(swarmLifecycleMetric.launchReceiptSha256 || '') && HASH_RE.test(swarmLifecycleMetric.restartProofSha256 || '');
  const cascadeLifecycle = !!swarmLifecycleMetric && swarmLifecycleMetric.completedAgents === 10000 &&
    swarmLifecycleMetric.uniqueAgents === 10000 && swarmLifecycleMetric.waves === 6 &&
    swarmLifecycleMetric.shards === 120 && swarmLifecycleMetric.launchCompleted === 10000 &&
    swarmLifecycleMetric.launchUniqueReceipts === 10000 && swarmLifecycleMetric.launchVerifiedReceipts === 10000 &&
    Number.isSafeInteger(swarmLifecycleMetric.killCount) && swarmLifecycleMetric.killCount > 0 &&
    Number.isSafeInteger(swarmLifecycleMetric.recoveries) && swarmLifecycleMetric.recoveries > 0 &&
    HASH_RE.test(swarmLifecycleMetric.launchReceiptSha256 || '') && HASH_RE.test(swarmLifecycleMetric.cascadeProofSha256 || '');
  const swarmLifecyclePassed = swarmLifecycleStatus === 'PASS' && (exactEntryPointLifecycle || cascadeLifecycle);
  const controlCharacters = input.controlCharacters;
  const passed = input.testsPassed;
  const failed = input.testsFailed;
  const gates = [
    gate('consensus', consensusRatio, Number.isFinite(consensusRatio) && consensusRatio >= 0.67),
    gate('inferenceThroughput', inferenceThroughput, Number.isFinite(inferenceThroughput) && inferenceThroughput > 0, inferenceThroughput === 0),
    gate('swarmLifecycle', swarmLifecycleMetric, swarmLifecyclePassed, swarmLifecycleGap),
    gate('controlCharacters', controlCharacters, Number.isSafeInteger(controlCharacters) && controlCharacters === 0),
    gate('tests', { passed, failed }, Number.isSafeInteger(passed) && passed > 0 && Number.isSafeInteger(failed) && failed === 0),
    gate('macos', macosEvidence || null, macosPassed)
  ];
  const localEligible = gates.every(item => item.status === 'pass') && input.productionEligibleClaim === true;
  const hostedEligible = input.hostedInferenceStatus === 'PASS';
  const productionEligible = localEligible;
  return Object.freeze({
    commitSha,
    testedHead: input.testedHead || commitSha,
    localEligible,
    hostedEligible,
    productionEligible,
    macosEvidence: macosEvidence || null,
    envFingerprint: digest(environment),
    testSuiteHash: digest(testGroups),
    gates,
    timestamp,
    runnerId
  });
}

function verifyReceiptEnvelope(envelope, options = {}) {
  const reasons = [];
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    return { valid: false, offlineEligible: false, reasons: ['envelope_missing_or_invalid'] };
  }
  const keys = Object.keys(envelope).sort();
  const expectedKeys = ['commitSha', 'envFingerprint', 'gates', 'hostedEligible', 'localEligible', 'macosEvidence', 'productionEligible', 'runnerId', 'testSuiteHash', 'testedHead', 'timestamp'].sort();
  if (stable(keys) !== stable(expectedKeys)) reasons.push('envelope_fields_invalid');
  if (typeof envelope.commitSha !== 'string' || !COMMIT_RE.test(envelope.commitSha)) reasons.push('commit_sha_invalid');
  if (typeof envelope.testedHead !== 'string' || !COMMIT_RE.test(envelope.testedHead)) reasons.push('tested_head_invalid');
  if (typeof envelope.envFingerprint !== 'string' || !HASH_RE.test(envelope.envFingerprint)) reasons.push('environment_fingerprint_invalid');
  if (typeof envelope.testSuiteHash !== 'string' || !HASH_RE.test(envelope.testSuiteHash)) reasons.push('test_suite_hash_invalid');
  if (typeof envelope.runnerId !== 'string' || !envelope.runnerId.trim() || envelope.runnerId.length > 128 || /[\u0000-\u001f\u007f]/.test(envelope.runnerId)) reasons.push('runner_id_invalid');
  const timestampMs = typeof envelope.timestamp === 'string' ? Date.parse(envelope.timestamp) : NaN;
  if (!Number.isFinite(timestampMs) || new Date(timestampMs).toISOString() !== envelope.timestamp) reasons.push('timestamp_invalid');
  if (options.expectedCommitSha && envelope.commitSha !== options.expectedCommitSha) reasons.push('commit_mismatch');
  const macosGate = (Array.isArray(envelope.gates) ? envelope.gates : []).find(item => item && item.name === 'macos');
  const macos = envelope.macosEvidence;
  const macosPass = !!macos && macos.status === 'PASS' && macos.headSha === envelope.testedHead && Number.isSafeInteger(macos.runId) && macos.runId > 0 && macos.node22 === 'PASS' && macos.node24 === 'PASS';
  if (!macosPass || !macosGate || macosGate.status !== 'pass' || stable(macosGate.metric) !== stable(macos)) reasons.push('macos_exact_head_gate_missing_or_invalid');
  if (options.environment && envelope.envFingerprint !== digest(options.environment)) reasons.push('environment_fingerprint_mismatch');
  if (options.testGroups && envelope.testSuiteHash !== digest(options.testGroups)) reasons.push('test_suite_hash_mismatch');

  const gates = Array.isArray(envelope.gates) ? envelope.gates : [];
  const names = gates.map(item => item && item.name);
  if (gates.length !== REQUIRED_GATES.length || REQUIRED_GATES.some(name => !names.includes(name)) || new Set(names).size !== names.length) {
    reasons.push('required_gate_missing_or_duplicate');
  }
  for (const item of gates) {
    if (!item || typeof item !== 'object' || !['pass', 'fail', 'gap'].includes(item.status)) {
      reasons.push('gate_shape_invalid');
      continue;
    }
    if (item.status === 'gap') {
      if (!['inferenceThroughput', 'swarmLifecycle'].includes(item.name) || item.metric !== null) reasons.push('gate_shape_invalid');
      else reasons.push('gate_gap:' + item.name);
      continue;
    }
    const metric = item.metric;
    let passed = false;
    if (item.name === 'consensus') passed = Number.isFinite(metric) && metric >= 0.67;
    else if (item.name === 'inferenceThroughput') passed = Number.isFinite(metric) && metric > 0;
    else if (item.name === 'swarmLifecycle') {
      const exactEntryPoint = metric && metric.source === 'exact-entrypoint-kill-restart' &&
        metric.completedDots === 10000 && metric.uniqueDots === 10000 &&
        Number.isSafeInteger(metric.launchWorkers) && metric.launchWorkers >= 128 &&
        metric.launchDots === 10000 && metric.launchCompleted === 10000 &&
        metric.launchUniqueReceipts === 10000 && metric.launchVerifiedReceipts === 10000 &&
        Number.isSafeInteger(metric.killCount) && metric.killCount > 0 &&
        Number.isSafeInteger(metric.recoveries) && metric.recoveries > 0 &&
        HASH_RE.test(metric.launchReceiptSha256 || '') && HASH_RE.test(metric.restartProofSha256 || '');
      const cascade = metric && metric.completedAgents === 10000 && metric.uniqueAgents === 10000 &&
        metric.waves === 6 && metric.shards === 120 && metric.launchCompleted === 10000 &&
        metric.launchUniqueReceipts === 10000 && metric.launchVerifiedReceipts === 10000 &&
        Number.isSafeInteger(metric.killCount) && metric.killCount > 0 &&
        Number.isSafeInteger(metric.recoveries) && metric.recoveries > 0 &&
        HASH_RE.test(metric.launchReceiptSha256 || '') && HASH_RE.test(metric.cascadeProofSha256 || '');
      passed = !!(exactEntryPoint || cascade);
    }
    else if (item.name === 'controlCharacters') passed = Number.isSafeInteger(metric) && metric === 0;
    else if (item.name === 'tests') passed = !!metric && Number.isSafeInteger(metric.passed) && metric.passed > 0 && Number.isSafeInteger(metric.failed) && metric.failed === 0;
    else if (item.name === 'macos') passed = macosPass && stable(metric) === stable(macos);
    else reasons.push('unknown_gate');
    if (item.status !== (passed ? 'pass' : 'fail')) reasons.push('gate_status_metric_mismatch:' + item.name);
    if (!passed || item.status !== 'pass') reasons.push('gate_not_green:' + item.name);
  }
  const allMandatoryPass = gates.length === REQUIRED_GATES.length && gates.every(item => item && item.status === 'pass');
  if (envelope.localEligible !== (allMandatoryPass && options.productionEligibleClaim === true)) reasons.push('local_eligibility_claim_mismatch');
  if (envelope.hostedEligible !== (options.hostedInferenceStatus === 'PASS')) reasons.push('hosted_eligibility_claim_mismatch');
  if (envelope.productionEligible !== (allMandatoryPass && options.productionEligibleClaim === true)) reasons.push('production_eligibility_claim_mismatch');
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const ageMs = now - timestampMs;
  if (!Number.isFinite(timestampMs) || ageMs < 0) reasons.push('timestamp_in_future');
  else if (ageMs >= 24 * 60 * 60 * 1000) reasons.push('receipt_expired');
  if (options.signatureVerified !== true) reasons.push('signature_not_verified');
  return {
    valid: !reasons.some(reason => !reason.startsWith('gate_not_green:') && !reason.startsWith('gate_gap:') && reason !== 'receipt_expired' && reason !== 'timestamp_in_future' && reason !== 'signature_not_verified'),
    offlineEligible: reasons.length === 0,
    ageMs: Number.isFinite(ageMs) ? ageMs : null,
    reasons
  };
}

module.exports = { createReceiptEnvelope, verifyReceiptEnvelope, stable, digest, REQUIRED_GATES };
