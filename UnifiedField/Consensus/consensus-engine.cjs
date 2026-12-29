'use strict';

const crypto = require('node:crypto');
const HASH_RE = /^[a-f0-9]{64}$/;
const VERDICTS = new Set(['AGREE', 'REJECT', 'ABSTAIN']);

function assert(condition, message) {
  if (!condition) throw new TypeError(message);
}
function canonicalize(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    assert(Number.isFinite(value), 'Canonical JSON cannot contain non-finite numbers');
    return value;
  }
  if (Array.isArray(value)) return value.map(canonicalize);
  assert(typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype,
    'Canonical JSON accepts only plain objects and arrays');
  const result = {};
  for (const key of Object.keys(value).sort()) {
    assert(value[key] !== undefined, 'Canonical JSON cannot contain undefined');
    result[key] = canonicalize(value[key]);
  }
  return result;
}
function canonicalJson(value) { return JSON.stringify(canonicalize(value)); }
function sha256(value) {
  return crypto.createHash('sha256').update(
    typeof value === 'string' ? value : canonicalJson(value), 'utf8'
  ).digest('hex');
}
function assertHash(value, label) {
  assert(typeof value === 'string' && HASH_RE.test(value), label + ' must be a lowercase SHA-256 hex digest');
}
function assertText(value, label) {
  assert(typeof value === 'string' && value.trim().length > 0, label + ' must be a non-empty string');
}
function assertHashList(value, label) {
  assert(Array.isArray(value), label + ' must be an array');
  for (const item of value) assertHash(item, label + ' item');
  assert(new Set(value).size === value.length, label + ' must not contain duplicates');
}
function withoutHash(record, field) {
  const copy = { ...record };
  delete copy[field];
  return copy;
}

function createProposal(input) {
  assert(input && typeof input === 'object' && !Array.isArray(input), 'proposal input must be an object');
  const proposal = { ...input };
  delete proposal.proposal_hash;
  assertText(proposal.proposal_id, 'proposal_id');
  assertHash(proposal.parent_hash, 'parent_hash');
  assertText(proposal.proposer_brain, 'proposer_brain');
  assertHash(proposal.canonical_prompt_hash, 'canonical_prompt_hash');
  assert(proposal.temperature_milli === 0, 'temperature_milli must be exactly 0');
  assert(typeof proposal.seed === 'string' || (Number.isSafeInteger(proposal.seed) && proposal.seed >= 0),
    'seed must be a non-negative safe integer or string');
  assert(Array.isArray(proposal.claims), 'claims must be an array');
  assertHashList(proposal.evidence_hashes, 'evidence_hashes');
  assert(typeof proposal.created_utc === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(proposal.created_utc) &&
    Number.isFinite(Date.parse(proposal.created_utc)), 'created_utc must be a valid UTC ISO-8601 timestamp');
  proposal.proposal_hash = sha256(proposal);
  return Object.freeze(proposal);
}
function verifyProposal(proposal) {
  if (!proposal || typeof proposal !== 'object') return false;
  try {
    assertHash(proposal.proposal_hash, 'proposal_hash');
    return createProposal(withoutHash(proposal, 'proposal_hash')).proposal_hash === proposal.proposal_hash;
  } catch { return false; }
}

function createVote(input, proposal) {
  assert(verifyProposal(proposal), 'vote requires a valid proposal');
  assert(input && typeof input === 'object' && !Array.isArray(input), 'vote input must be an object');
  const vote = { ...input };
  delete vote.vote_hash;
  assert(vote.proposal_hash === proposal.proposal_hash, 'vote proposal_hash does not match proposal');
  assertText(vote.voter_brain, 'voter_brain');
  assert(VERDICTS.has(vote.verdict), 'verdict must be AGREE, REJECT, or ABSTAIN');
  assert(vote.claim_verdicts && typeof vote.claim_verdicts === 'object' &&
    !Array.isArray(vote.claim_verdicts), 'claim_verdicts must be an object');
  for (const verdict of Object.values(vote.claim_verdicts)) {
    assert(VERDICTS.has(verdict), 'each claim verdict must be AGREE, REJECT, or ABSTAIN');
  }
  assertHashList(vote.evidence_hashes, 'vote evidence_hashes');
  const allowedEvidence = new Set(proposal.evidence_hashes);
  assert(vote.evidence_hashes.every(hash => allowedEvidence.has(hash)),
    'vote evidence_hashes must be drawn from proposal evidence_hashes');
  assert(vote.tokens && typeof vote.tokens === 'object' && !Array.isArray(vote.tokens),
    'tokens must contain input, output, and total counts');
  for (const key of ['input', 'output', 'total']) {
    assert(Number.isSafeInteger(vote.tokens[key]) && vote.tokens[key] >= 0,
      'tokens.' + key + ' must be a non-negative safe integer');
  }
  assert(vote.tokens.total === vote.tokens.input + vote.tokens.output,
    'tokens.total must equal input plus output');
  assert(vote.inference_count === 1, 'each vote must represent exactly one actual inference');
  vote.vote_hash = sha256(vote);
  return Object.freeze(vote);
}
function verifyVote(vote, proposal) {
  if (!vote || typeof vote !== 'object' || !verifyProposal(proposal)) return false;
  try {
    assertHash(vote.vote_hash, 'vote_hash');
    return createVote(withoutHash(vote, 'vote_hash'), proposal).vote_hash === vote.vote_hash;
  } catch { return false; }
}

function createReceipt(proposal, votes, quorum_threshold) {
  assert(verifyProposal(proposal), 'receipt requires a valid proposal');
  assert(Array.isArray(votes), 'votes must be an array');
  assert(Number.isSafeInteger(quorum_threshold) && quorum_threshold > 0,
    'quorum_threshold must be a positive safe integer');
  const seen = new Set();
  for (const vote of votes) {
    assert(verifyVote(vote, proposal), 'receipt contains an invalid vote');
    assert(!seen.has(vote.voter_brain), 'a brain may cast only one vote per proposal');
    seen.add(vote.voter_brain);
  }
  const counts = {
    agree: votes.filter(v => v.verdict === 'AGREE').length,
    reject: votes.filter(v => v.verdict === 'REJECT').length,
    abstain: votes.filter(v => v.verdict === 'ABSTAIN').length
  };
  const receipt = {
    proposal_hash: proposal.proposal_hash,
    quorum_threshold,
    vote_count: votes.length,
    counts,
    decision: counts.agree >= quorum_threshold ? 'ACCEPT' : 'NO_QUORUM'
  };
  receipt.receipt_hash = sha256(receipt);
  return Object.freeze(receipt);
}
function verifyReceipt(receipt, proposal, votes) {
  if (!receipt || typeof receipt !== 'object') return false;
  try {
    const rebuilt = createReceipt(proposal, votes, receipt.quorum_threshold);
    return rebuilt.receipt_hash === receipt.receipt_hash &&
      canonicalJson(withoutHash(receipt, 'receipt_hash')) ===
      canonicalJson(withoutHash(rebuilt, 'receipt_hash'));
  } catch { return false; }
}

module.exports = {
  canonicalJson, sha256, createProposal, verifyProposal,
  createVote, verifyVote, createReceipt, verifyReceipt
};
