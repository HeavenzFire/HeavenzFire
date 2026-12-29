'use strict';

const crypto = require('node:crypto');

const COMMIT = /^[a-f0-9]{40}$/;
const HASH = /^[a-f0-9]{64}$/;
const FIELDS = [
  'commitSha', 'decision', 'driftHash', 'driftScore', 'epilogueHash',
  'errorRate', 'quorumHealth', 'sentinelId', 'signature', 'timestamp'
].sort();
const HEALTHY_DRIFT_MAX = 0.05;
const ALERT_DRIFT_MIN = 0.10;
const HEALTHY_QUORUM_MIN = 0.67;
const ALERT_QUORUM_MIN = 0.67;
const HEALTHY_ERROR_MAX = 0.01;
const ALERT_ERROR_MIN = 0.05;

function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined || (typeof value === 'number' && !Number.isFinite(value))) {
      throw new TypeError('non_canonical_value');
    }
    return encoded;
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key =>
    JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function sha256(value) {
  return crypto.createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}

function identityPayload(report) {
  const { sentinelId, signature, ...payload } = report;
  return payload;
}

function unsignedPayload(report) {
  const { signature, ...payload } = report;
  return payload;
}

function signPayload(payload, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new TypeError('private_key_must_be_ed25519');
  }
  return crypto.sign(null, Buffer.from(canonical(payload)), key).toString('base64');
}

function validateShape(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report) ||
      canonical(Object.keys(report).sort()) !== canonical(FIELDS) ||
      !COMMIT.test(report.commitSha || '') ||
      !HASH.test(report.epilogueHash || '') ||
      !HASH.test(report.driftHash || '') ||
      !Number.isFinite(report.driftScore) || report.driftScore < 0 || report.driftScore > 1 ||
      !Number.isFinite(report.quorumHealth) || report.quorumHealth < 0 || report.quorumHealth > 1 ||
      !Number.isFinite(report.errorRate) || report.errorRate < 0 || report.errorRate > 1 ||
      !['healthy', 'alert', 'hold'].includes(report.decision) ||
      typeof report.timestamp !== 'string' ||
      !Number.isFinite(Date.parse(report.timestamp)) ||
      new Date(report.timestamp).toISOString() !== report.timestamp ||
      typeof report.sentinelId !== 'string' || !HASH.test(report.sentinelId) ||
      typeof report.signature !== 'string' || !report.signature) {
    throw new TypeError('sentinel_report_invalid');
  }
}

function classify(metrics) {
  if (metrics.driftScore > ALERT_DRIFT_MIN ||
      metrics.errorRate > ALERT_ERROR_MIN ||
      metrics.quorumHealth < ALERT_QUORUM_MIN) return 'alert';
  if (metrics.driftScore <= HEALTHY_DRIFT_MAX &&
      metrics.quorumHealth >= HEALTHY_QUORUM_MIN &&
      metrics.errorRate <= HEALTHY_ERROR_MAX) return 'healthy';
  return 'hold';
}

function build(input, privateKey) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('sentinel_input_invalid');
  }
  const payload = {
    commitSha: input.commitSha,
    epilogueHash: input.epilogueHash,
    driftHash: input.driftHash,
    driftScore: input.driftScore,
    quorumHealth: input.quorumHealth,
    errorRate: input.errorRate,
    decision: input.decision || classify(input),
    timestamp: input.timestamp
  };
  const report = { ...payload, sentinelId: sha256(payload) };
  validateShape({ ...report, signature: 'pending' });
  if (report.decision !== classify(report)) throw new TypeError('sentinel_decision_mismatch');
  return { ...report, signature: signPayload(report, privateKey) };
}

function result(decision, reason, report, extra = {}) {
  return {
    ok: decision === 'healthy',
    decision,
    reason,
    exitCode: decision === 'healthy' ? 0 : decision === 'alert' || decision === 'hold' ? 1 : 2,
    ...(report ? {
      sentinelId: report.sentinelId,
      commitSha: report.commitSha,
      epilogueHash: report.epilogueHash,
      driftHash: report.driftHash,
      driftScore: report.driftScore,
      quorumHealth: report.quorumHealth,
      errorRate: report.errorRate
    } : {}),
    ...extra
  };
}

function evaluate(report, publicKey, options = {}) {
  try {
    validateShape(report);
    if (report.sentinelId !== sha256(identityPayload(report))) {
      return result('invalid', 'sentinel_id_mismatch');
    }
    if (options.expectedCommitSha &&
        (!COMMIT.test(options.expectedCommitSha) || report.commitSha !== options.expectedCommitSha)) {
      return result('invalid', 'commit_mismatch');
    }
    const signature = Buffer.from(report.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== report.signature || !publicKey) {
      return result('invalid', 'signature_invalid');
    }
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    if (key.asymmetricKeyType !== 'ed25519' ||
        !crypto.verify(null, Buffer.from(canonical(unsignedPayload(report))), key, signature)) {
      return result('invalid', 'signature_invalid');
    }
    const decision = classify(report);
    if (report.decision !== decision) {
      return result('invalid', 'decision_mismatch', report, { expectedDecision: decision });
    }
    const reason = decision === 'healthy' ? 'within_healthy_limits'
      : decision === 'alert' ? 'post_deploy_threshold_breached' : 'outside_healthy_band';
    return result(decision, reason, report);
  } catch (error) {
    return result('invalid', error.message || 'sentinel_report_invalid');
  }
}

module.exports = {
  canonical, sha256, build, evaluate, classify, identityPayload, unsignedPayload,
  validateShape, HEALTHY_DRIFT_MAX, ALERT_DRIFT_MIN, HEALTHY_QUORUM_MIN,
  ALERT_QUORUM_MIN, HEALTHY_ERROR_MAX, ALERT_ERROR_MIN
};
