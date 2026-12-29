'use strict';

const crypto = require('node:crypto');

const SHA = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const MIN_THRESHOLD = 0.67;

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

function votePayload(quorum, vote) {
  return {
    quorumId: quorum.quorumId,
    prNumber: quorum.prNumber,
    baseSha: quorum.baseSha,
    headSha: quorum.headSha,
    threshold: quorum.threshold,
    dotId: vote.dotId,
    decision: vote.decision,
    weight: vote.weight
  };
}

function verifyVote(quorum, vote, publicKey) {
  try {
    if (typeof vote.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(vote.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== vote.signature) return false;
    const key = publicKey && publicKey.type === 'public'
      ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, Buffer.from(canonical(votePayload(quorum, vote))), key, signature);
  } catch {
    return false;
  }
}

function result(decision, reason, extra = {}) {
  return { ok: decision === 'approve', decision, reason, exitCode:
    decision === 'approve' ? 0 : decision === 'reject' ? 1 : 2, ...extra };
}

function evaluate(quorum, options = {}) {
  if (!quorum || typeof quorum !== 'object' || Array.isArray(quorum) ||
      typeof quorum.quorumId !== 'string' || !quorum.quorumId.trim() ||
      !Number.isSafeInteger(quorum.prNumber) || quorum.prNumber <= 0 ||
      !COMMIT.test(quorum.baseSha || '') || !COMMIT.test(quorum.headSha || '') ||
      !Array.isArray(quorum.votes) || !Number.isFinite(quorum.threshold) ||
      quorum.threshold < MIN_THRESHOLD || quorum.threshold > 1 ||
      !['approve', 'reject', 'conflict'].includes(quorum.decision) ||
      typeof quorum.timestamp !== 'string' || !Number.isFinite(Date.parse(quorum.timestamp))) {
    return result('reject', 'quorum_shape_invalid');
  }

  const expectedBaseSha = options.expectedBaseSha;
  if (!COMMIT.test(expectedBaseSha || '') || quorum.baseSha !== expectedBaseSha) {
    return result('reject', 'stale_base');
  }
  if (quorum.votes.length === 0) return result('reject', 'insufficient_weight', { approvalWeight: 0, totalWeight: 0 });

  const voters = new Set();
  let approvalWeight = 0;
  let totalWeight = 0;
  let hasReject = false;
  let hasConflict = false;
  const keys = options.publicKeys || {};

  for (const vote of quorum.votes) {
    if (!vote || typeof vote !== 'object' || typeof vote.dotId !== 'string' ||
        !vote.dotId.trim() || voters.has(vote.dotId)) {
      return result('reject', 'duplicate_or_invalid_voter');
    }
    voters.add(vote.dotId);
    if (!['approve', 'reject', 'conflict'].includes(vote.decision) ||
        !Number.isFinite(vote.weight) || vote.weight <= 0) {
      return result('reject', 'vote_shape_invalid');
    }
    if (!verifyVote(quorum, vote, keys[vote.dotId])) {
      return result('reject', 'vote_signature_invalid', { dotId: vote.dotId });
    }
    totalWeight += vote.weight;
    if (vote.decision === 'approve') approvalWeight += vote.weight;
    if (vote.decision === 'reject') hasReject = true;
    if (vote.decision === 'conflict') hasConflict = true;
  }

  const ratio = totalWeight > 0 ? approvalWeight / totalWeight : 0;
  let decision;
  let reason;
  if (hasConflict || (hasReject && approvalWeight > 0)) {
    decision = 'conflict';
    reason = 'conflicting_votes';
  } else if (hasReject) {
    decision = 'reject';
    reason = 'rejection_vote';
  } else if (approvalWeight < quorum.threshold || approvalWeight < MIN_THRESHOLD) {
    decision = 'reject';
    reason = 'insufficient_weight';
  } else {
    decision = 'approve';
    reason = 'weighted_quorum_reached';
  }

  if (quorum.decision !== decision) {
    return result('conflict', 'declared_decision_mismatch', { computedDecision: decision, approvalWeight, totalWeight, approvalRatio: ratio });
  }
  return result(decision, reason, {
    quorumId: quorum.quorumId,
    prNumber: quorum.prNumber,
    baseSha: quorum.baseSha,
    headSha: quorum.headSha,
    approvalWeight,
    totalWeight,
    approvalRatio: ratio,
    quorumHash: sha256(quorum)
  });
}

function signVote(quorum, vote, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return {
    ...vote,
    signature: crypto.sign(null, Buffer.from(canonical(votePayload(quorum, vote))), key).toString('base64')
  };
}

module.exports = { canonical, sha256, votePayload, verifyVote, signVote, evaluate, MIN_THRESHOLD };
