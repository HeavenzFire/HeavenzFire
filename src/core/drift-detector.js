'use strict';

const crypto = require('node:crypto');

const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const MAX_ACTIVE_DOTS = 10000;
const HEALTHY_DRIFT_MAX = 0.05;
const REJECT_DRIFT_MIN = 0.10;
const MIN_QUORUM_HEALTH = 0.67;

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

function payload(report) {
  const { signature, ...unsigned } = report;
  return unsigned;
}

function calculatedDrift(expected, observed) {
  return expected === 0
    ? (observed === 0 ? 0 : 1)
    : Math.abs(observed - expected) / expected;
}

function verifySignature(report, publicKey) {
  try {
    if (typeof report.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(report.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== report.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, Buffer.from(canonical(payload(report))), key, signature);
  } catch {
    return false;
  }
}

function outcome(status, reason, extra = {}) {
  return {
    ok: status === 'healthy',
    status,
    reason,
    exitCode: status === 'healthy' ? 0 : status === 'drift' ? 1 : 2,
    ...extra
  };
}

function evaluate(report, options = {}) {
  if (!report || typeof report !== 'object' || Array.isArray(report) ||
      report.version !== 1 ||
      typeof report.reportId !== 'string' || !report.reportId.trim() ||
      !COMMIT.test(report.commitSha || '') ||
      !SHA256.test(report.checkpointHash || '') ||
      !Number.isSafeInteger(report.expectedActiveDots) || report.expectedActiveDots < 0 ||
      !Number.isSafeInteger(report.observedActiveDots) || report.observedActiveDots < 0 ||
      report.observedActiveDots > MAX_ACTIVE_DOTS ||
      !Number.isFinite(report.driftScore) || report.driftScore < 0 ||
      !Number.isFinite(report.quorumHealth) || report.quorumHealth < 0 || report.quorumHealth > 1 ||
      typeof report.timestamp !== 'string' || !Number.isFinite(Date.parse(report.timestamp)) ||
      typeof report.signature !== 'string') {
    return outcome('invalid', 'report_shape_invalid');
  }

  const expectedDrift = calculatedDrift(report.expectedActiveDots, report.observedActiveDots);
  if (Math.abs(report.driftScore - expectedDrift) > 1e-12) {
    return outcome('invalid', 'drift_score_mismatch', { calculatedDrift: expectedDrift });
  }
  if (!verifySignature(report, options.publicKey)) {
    return outcome('invalid', 'signature_invalid');
  }
  if (report.quorumHealth < MIN_QUORUM_HEALTH) {
    return outcome('invalid', 'quorum_health_below_minimum', { quorumHealth: report.quorumHealth });
  }
  if (report.driftScore > REJECT_DRIFT_MIN) {
    return outcome('drift', 'drift_exceeds_rejection_limit', {
      driftScore: report.driftScore,
      expectedActiveDots: report.expectedActiveDots,
      observedActiveDots: report.observedActiveDots
    });
  }
  if (report.driftScore > HEALTHY_DRIFT_MAX) {
    return outcome('drift', 'drift_above_healthy_limit', {
      driftScore: report.driftScore,
      expectedActiveDots: report.expectedActiveDots,
      observedActiveDots: report.observedActiveDots
    });
  }
  return outcome('healthy', 'within_healthy_limits', {
    reportId: report.reportId,
    commitSha: report.commitSha,
    checkpointHash: report.checkpointHash,
    expectedActiveDots: report.expectedActiveDots,
    observedActiveDots: report.observedActiveDots,
    driftScore: report.driftScore,
    quorumHealth: report.quorumHealth,
    reportHash: sha256(report)
  });
}

function signReport(report, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  const unsigned = { ...report };
  delete unsigned.signature;
  return {
    ...unsigned,
    signature: crypto.sign(null, Buffer.from(canonical(unsigned)), key).toString('base64')
  };
}

module.exports = {
  canonical, sha256, calculatedDrift, verifySignature, signReport, evaluate,
  MAX_ACTIVE_DOTS, HEALTHY_DRIFT_MAX, REJECT_DRIFT_MIN, MIN_QUORUM_HEALTH
};
