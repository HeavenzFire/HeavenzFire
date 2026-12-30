'use strict';

const crypto = require('node:crypto');

const VERSION = 'ReadinessProbe v1';
const FIELDS = [
  'probeId', 'commitSha', 'signoffHash', 'activeDots',
  'latencyMs', 'errorRate', 'decision', 'timestamp'
];
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const DECISIONS = new Set(['ready', 'hold']);
const LIMITS = Object.freeze({
  maxActiveDots: 10000,
  maxLatencyMs: 2000,
  maxReadyErrorRate: 0.01,
  maxRejectedErrorRate: 0.05
});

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

function unsignedPayload(probe) {
  const { signature, ...unsigned } = probe;
  return { version: VERSION, ...unsigned };
}

function canonicalPayload(probe) {
  const unsigned = unsignedPayload(probe);
  const { version, ...payload } = unsigned;
  return Buffer.from('{"version":' + JSON.stringify(version) + ',' + canonical(payload).slice(1), 'utf8');
}

function sha256(value) {
  return crypto.createHash('sha256').update(
    Buffer.isBuffer(value) ? value : Buffer.from(canonical(value), 'utf8')
  ).digest('hex');
}

function verifySignature(probe, publicKey) {
  try {
    if (typeof probe.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(probe.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== probe.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, canonicalPayload(probe), key, signature);
  } catch {
    return false;
  }
}

function signProbe(probe, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return {
    ...probe,
    signature: crypto.sign(null, canonicalPayload(probe), key).toString('base64')
  };
}

function result(decision, reason, extra = {}) {
  return {
    ok: decision === 'ready',
    decision,
    reason,
    exitCode: decision === 'ready' ? 0 : decision === 'hold' ? 1 : 2,
    ...extra
  };
}

function validTimestamp(value) {
  return typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function validSchema(probe) {
  if (!probe || typeof probe !== 'object' || Array.isArray(probe)) return false;
  const keys = Object.keys(probe).sort();
  const expected = [...FIELDS, 'signature'].sort();
  return keys.length === expected.length && keys.every((key, index) => key === expected[index]) &&
    typeof probe.probeId === 'string' && probe.probeId.trim().length > 0 &&
    COMMIT.test(probe.commitSha || '') &&
    SHA256.test(probe.signoffHash || '') &&
    Number.isSafeInteger(probe.activeDots) && probe.activeDots >= 0 &&
    typeof probe.latencyMs === 'number' && Number.isFinite(probe.latencyMs) && probe.latencyMs >= 0 &&
    typeof probe.errorRate === 'number' && Number.isFinite(probe.errorRate) &&
    probe.errorRate >= 0 && probe.errorRate <= 1 &&
    DECISIONS.has(probe.decision) &&
    validTimestamp(probe.timestamp) &&
    typeof probe.signature === 'string';
}

function evaluate(probe, options = {}) {
  if (!validSchema(probe)) return result('invalid', 'probe_schema_invalid');

  if (!verifySignature(probe, options.publicKey)) {
    return result('invalid', 'signature_invalid');
  }

  if (probe.latencyMs > LIMITS.maxLatencyMs) {
    return result('invalid', 'latency_limit_exceeded', { latencyMs: probe.latencyMs });
  }
  if (probe.errorRate > LIMITS.maxRejectedErrorRate) {
    return result('invalid', 'error_rate_rejected', { errorRate: probe.errorRate });
  }
  if (probe.activeDots > LIMITS.maxActiveDots) {
    return result('hold', 'active_dot_limit_exceeded', { activeDots: probe.activeDots });
  }
  if (probe.errorRate > LIMITS.maxReadyErrorRate) {
    return result('hold', 'error_rate_above_ready_threshold', { errorRate: probe.errorRate });
  }
  if (probe.decision !== 'ready') {
    return result('hold', 'probe_requests_hold');
  }

  const payload = canonicalPayload(probe);
  return result('ready', 'signed_readiness_evidence_valid', {
    probeId: probe.probeId,
    commitSha: probe.commitSha,
    signoffHash: probe.signoffHash,
    activeDots: probe.activeDots,
    latencyMs: probe.latencyMs,
    errorRate: probe.errorRate,
    probeHash: sha256(payload)
  });
}

module.exports = {
  VERSION, FIELDS, LIMITS, canonical, canonicalPayload, sha256,
  signProbe, verifySignature, evaluate
};
