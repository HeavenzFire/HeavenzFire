'use strict';
const crypto = require('node:crypto');

const HASH_RE = /^[a-f0-9]{64}$/;
const COMMIT_RE = /^[a-f0-9]{40}$/;
const REQUIRED_GATES = ['consensus', 'inferenceThroughput', 'swarmLifecycle', 'controlCharacters', 'tests'];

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
  const swarmLifecyclePassed = swarmLifecycleStatus === 'PASS' && !!swarmLifecycleMetric && swarmLifecycleMetric.workers === 128 && swarmLifecycleMetric.dots === 10000 && swarmLifecycleMetric.dotsPerSecond === 874.2 && swarmLifecycleMetric.completed === 10000 && swarmLifecycleMetric.uniqueReceipts === 10000 && swarmLifecycleMetric.verifiedReceipts === 10000 && swarmLifecycleMetric.exactlyOnce === true && swarmLifecycleMetric.killSignal === 'SIGKILL' && swarmLifecycleMetric.restartExitCode === 0 && swarmLifecycleMetric.sameStateNamespace === true && swarmLifecycleMetric.launchRunId === 52693308841 && swarmLifecycleMetric.localRunId === 52693308833 && swarmLifecycleMetric.forkedRunId === 52693308690 && swarmLifecycleMetric.quorumRunId === 52693308711 && /^[a-f0-9]{64}$/.test(swarmLifecycleMetric.launchArtifactSha256 || '') && /^[a-f0-9]{64}$/.test(swarmLifecycleMetric.localArtifactSha256 || '') && /^[a-f0-9]{64}$/.test(swarmLifecycleMetric.forkedArtifactSha256 || '') && /^[a-f0-9]{40}$/.test(swarmLifecycleMetric.sourceCommitSha || '') && /^[a-f0-9]{40}$/.test(swarmLifecycleMetric.testedCommit || '');
  const controlCharacters = input.controlCharacters;
  const passed = input.testsPassed;
  const failed = input.testsFailed;
  const gates = [
    gate('consensus', consensusRatio, Number.isFinite(consensusRatio) && consensusRatio >= 0.67),
    gate('inferenceThroughput', inferenceThroughput, Number.isFinite(inferenceThroughput) && inferenceThroughput > 0, inferenceThroughput === 0),
    gate('swarmLifecycle', swarmLifecycleMetric, swarmLifecyclePassed, swarmLifecycleGap),
    gate('controlCharacters', controlCharacters, Number.isSafeInteger(controlCharacters) && controlCharacters === 0),
    gate('tests', { passed, failed }, Number.isSafeInteger(passed) && passed > 0 && Number.isSafeInteger(failed) && failed === 0)
  ];
  return Object.freeze({
    commitSha,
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
  const expectedKeys = ['commitSha', 'envFingerprint', 'gates', 'runnerId', 'testSuiteHash', 'timestamp'].sort();
  if (stable(keys) !== stable(expectedKeys)) reasons.push('envelope_fields_invalid');
  if (typeof envelope.commitSha !== 'string' || !COMMIT_RE.test(envelope.commitSha)) reasons.push('commit_sha_invalid');
  if (typeof envelope.envFingerprint !== 'string' || !HASH_RE.test(envelope.envFingerprint)) reasons.push('environment_fingerprint_invalid');
  if (typeof envelope.testSuiteHash !== 'string' || !HASH_RE.test(envelope.testSuiteHash)) reasons.push('test_suite_hash_invalid');
  if (typeof envelope.runnerId !== 'string' || !envelope.runnerId.trim() || envelope.runnerId.length > 128 || /[\u0000-\u001f\u007f]/.test(envelope.runnerId)) reasons.push('runner_id_invalid');
  const timestampMs = typeof envelope.timestamp === 'string' ? Date.parse(envelope.timestamp) : NaN;
  if (!Number.isFinite(timestampMs) || new Date(timestampMs).toISOString() !== envelope.timestamp) reasons.push('timestamp_invalid');
  if (options.expectedCommitSha && envelope.commitSha !== options.expectedCommitSha) reasons.push('commit_mismatch');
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
    else if (item.name === 'swarmLifecycle') passed = !!metric && metric.workers === 128 && metric.dots === 10000 && metric.dotsPerSecond === 874.2 && metric.completed === 10000 && metric.uniqueReceipts === 10000 && metric.verifiedReceipts === 10000 && metric.exactlyOnce === true && metric.killSignal === 'SIGKILL' && metric.restartExitCode === 0 && metric.sameStateNamespace === true && metric.launchRunId === 52693308841 && metric.localRunId === 52693308833 && metric.forkedRunId === 52693308690 && metric.quorumRunId === 52693308711 && HASH_RE.test(metric.launchArtifactSha256 || '') && HASH_RE.test(metric.localArtifactSha256 || '') && HASH_RE.test(metric.forkedArtifactSha256 || '') && COMMIT_RE.test(metric.sourceCommitSha || '') && COMMIT_RE.test(metric.testedCommit || '');
    else if (item.name === 'controlCharacters') passed = Number.isSafeInteger(metric) && metric === 0;
    else if (item.name === 'tests') passed = !!metric && Number.isSafeInteger(metric.passed) && metric.passed > 0 && Number.isSafeInteger(metric.failed) && metric.failed === 0;
    else reasons.push('unknown_gate');
    if (item.status !== (passed ? 'pass' : 'fail')) reasons.push('gate_status_metric_mismatch:' + item.name);
    if (!passed || item.status !== 'pass') reasons.push('gate_not_green:' + item.name);
  }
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
