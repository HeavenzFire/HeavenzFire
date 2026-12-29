'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sha256, createProposal, verifyProposal, createVote, verifyVote,
  createReceipt, verifyReceipt
} = require('./consensus-engine.cjs');

const evidence = sha256('evidence:v1');
const prompt = sha256('canonical prompt:v1');
const parent = sha256('parent:v1');

function proposal() {
  return createProposal({
    proposal_id: 'proposal-test-001',
    parent_hash: parent,
    proposer_brain: 'brain-architect',
    canonical_prompt_hash: prompt,
    temperature_milli: 0,
    seed: 17,
    claims: [{ id: 'claim-1', text: 'The invariant holds.' }],
    evidence_hashes: [evidence],
    created_utc: '2026-12-28T20:00:00.000Z'
  });
}
function vote(p, brain, verdict = 'AGREE') {
  return createVote({
    proposal_hash: p.proposal_hash,
    voter_brain: brain,
    verdict,
    claim_verdicts: { 'claim-1': verdict },
    evidence_hashes: [evidence],
    tokens: { input: 120, output: 30, total: 150 },
    inference_count: 1
  }, p);
}

test('proposal hash is deterministic and tamper-evident', () => {
  const first = proposal();
  const second = proposal();
  assert.equal(first.proposal_hash, second.proposal_hash);
  assert.equal(verifyProposal(first), true);
  assert.equal(verifyProposal({ ...first, proposer_brain: 'changed' }), false);
});
test('vote is bound to proposal, evidence, and one inference', () => {
  const p = proposal();
  const v = vote(p, 'brain-a');
  assert.equal(verifyVote(v, p), true);
  assert.equal(verifyVote({ ...v, tokens: { input: 1, output: 1, total: 2 } }, p), false);
  assert.throws(() => createVote({ ...v, inference_count: 0 }, p), /exactly one actual inference/);
});
test('receipt reaches quorum and is reproducible', () => {
  const p = proposal();
  const votes = [vote(p, 'brain-a'), vote(p, 'brain-b'), vote(p, 'brain-c', 'ABSTAIN')];
  const receipt = createReceipt(p, votes, 2);
  assert.equal(receipt.decision, 'ACCEPT');
  assert.deepEqual(receipt.counts, { agree: 2, reject: 0, abstain: 1 });
  assert.equal(verifyReceipt(receipt, p, votes), true);
});
test('duplicate brain votes are rejected', () => {
  const p = proposal();
  assert.throws(() => createReceipt(p, [
    vote(p, 'brain-a'), vote(p, 'brain-a', 'REJECT')
  ], 1), /only one vote/);
});
test('insufficient agreement does not manufacture quorum', () => {
  const p = proposal();
  const votes = [vote(p, 'brain-a', 'REJECT'), vote(p, 'brain-b', 'ABSTAIN')];
  assert.equal(createReceipt(p, votes, 2).decision, 'NO_QUORUM');
});
test('non-zero temperature and unlisted evidence are rejected', () => {
  const p = proposal();
  assert.throws(() => createProposal({ ...p, temperature_milli: 1 }), /exactly 0/);
  assert.throws(() => createVote({
    proposal_hash: p.proposal_hash, voter_brain: 'brain-x', verdict: 'AGREE',
    claim_verdicts: {}, evidence_hashes: [sha256('unlisted')],
    tokens: { input: 0, output: 0, total: 0 }, inference_count: 1
  }, p), /drawn from proposal/);
});
