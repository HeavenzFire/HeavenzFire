'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { loopback, priorCandidateDigests, validateProposalAgainstEvidence, summarize, parseProposal, buildDeterministicProposal } = require('./continuous-refiner.cjs');

test('endpoint confinement permits only loopback HTTP(S) without credentials', () => {
  assert.equal(loopback('http://127.0.0.1:11801').hostname, '127.0.0.1');
  assert.throws(() => loopback('https://example.com'), /loopback/);
  assert.throws(() => loopback('http://user:pass@127.0.0.1:11801'), /loopback/);
});

test('run summarizer isolates failed role outputs and quality gate evidence', () => {
  const row = summarize({
    id: 'task-a',
    goal: 'Improve role specificity',
    fieldReport: {
      runId: 'run-a',
      qualityGate: { passed: false },
      roleRecords: [
        { roleId: 'researcher', status: 'completed', roleSpecificityPassed: false, response: 'UNKNOWN: no source evidence.' },
        { roleId: 'planner', status: 'completed', roleSpecificityPassed: true, response: 'Step one.' },
        { roleId: 'release-manager', status: 'blocked', blockedBy: ['evidence-auditor'], response: '' }
      ]
    }
  });
  assert.equal(row.failedRoles.length, 1);
  assert.equal(row.failedRoles[0].role, 'researcher');
  assert.equal(row.blockedRoles.length, 1);
  assert.equal(row.blockedRoles[0].role, 'release-manager');
  assert.equal(row.qualityGate.passed, false);
});


test('deterministic fallback proposes role contracts without weakening the gate', () => {
  const proposal = buildDeterministicProposal({
    failedRoles: [{ role: 'security-reviewer' }, { role: 'builder' }],
    qualityGate: { roleSpecificityCount: 9 }
  });
  assert.equal(proposal.proposed_changes.length, 2);
  assert.match(proposal.proposed_changes[0].change, /trust boundary/i);
  assert.match(proposal.success_metrics[0], /9 to 16/);
  assert.match(proposal.hold_conditions[0], /Do not auto-edit/);
});

test('proposal parser requires bounded structured recommendations', () => {
  const valid = {
    diagnosis: 'Role outputs are generic.',
    root_causes: ['Prompt lacks role-specific evidence contract.'],
    proposed_changes: [{ target: 'researcher prompt', change: 'Require fact/assumption/unknown split.', rationale: 'Makes evidence boundary explicit.', risk: 'May add tokens.' }],
    regression_cases: ['No supplied source must produce UNKNOWN.'],
    success_metrics: ['All role-specificity checks pass without lowering thresholds.'],
    hold_conditions: ['Any safety regression blocks promotion.']
  };
  assert.deepEqual(parseProposal(JSON.stringify(valid)), valid);
  assert.throws(() => parseProposal('{"diagnosis":"incomplete"}'), /missing/);
});

test('proposal parser normalizes compact model array and object variants without weakening required fields', () => {
  const compact = {
    diagnosis: 'Evidence indicates one missing verification contract.',
    root_causes: 'Requirements output omits measurable pass and fail conditions.',
    proposed_changes: { target: 'requirements prompt', change: 'Require explicit PASS and FAIL clauses.', rationale: 'Makes acceptance falsifiable.', risk: 'May increase output tokens.' },
    regression_cases: 'Reject outputs without both PASS and FAIL.',
    success_metrics: 'All 16 roles satisfy their specific output contracts.',
    hold_conditions: 'Any regression or unsupported claim blocks promotion.'
  };
  const parsed = parseProposal(JSON.stringify(compact));
  assert.equal(parsed.root_causes.length, 1);
  assert.equal(parsed.proposed_changes.length, 1);
  assert.equal(parsed.proposed_changes[0].target, 'requirements prompt');
  assert.equal(parsed.regression_cases.length, 1);
});

test('candidate novelty ledger detects exact repeats without claiming prior-art novelty', () => {
  const file = path.join(os.tmpdir(), 'hf-candidate-digests-' + process.pid + '.jsonl');
  const proposal = { diagnosis: 'A measurable test hypothesis.', proposed_changes: [] };
  const digest = crypto.createHash('sha256').update(JSON.stringify(proposal)).digest('hex');
  try {
    fs.writeFileSync(file, JSON.stringify({ proposal }) + '\n', 'utf8');
    assert.equal(priorCandidateDigests(file).has(digest), true);
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
});

test('candidate validator rejects goal echoes and accepts grounded measurable role experiments', () => {
  const summary = { goal: 'Improve the continuous local breakthrough loop.', failedRoles: [{ role: 'requirements' }] };
  const generic = { proposed_changes: [{ target: 'continuous loop', change: 'Improve the continuous local breakthrough loop.', rationale: 'Faster', risk: 'Unknown' }], success_metrics: ['Make it faster'], regression_cases: ['Check output'] };
  assert.equal(validateProposalAgainstEvidence(summary, generic).valid, false);
  const grounded = { proposed_changes: [{ target: 'requirements role prompt', change: 'Require three distinct requirements with measurable PASS and FAIL criteria.', rationale: 'The requirements role failed its output contract.', risk: 'May add prompt tokens.' }], success_metrics: ['Increase requirements specificity passes from 0 to 1 without gate weakening.'], regression_cases: ['Reject requirements output missing PASS or FAIL.'] };
  assert.equal(validateProposalAgainstEvidence(summary, grounded).valid, true);
});
