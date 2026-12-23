'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { executePlan, ARTIFACT_ROOT } = require('./agentic-executor.cjs');
const allowedPolicy = { entries: [], preferences: { consentGranted: true } };

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'angelus-exec-'));
  fs.mkdirSync(path.join(root, 'docs'));
  fs.writeFileSync(path.join(root, 'docs', 'brief.txt'), 'bounded objective');
  return { root, ledger: path.join(ARTIFACT_ROOT, 'evidence.jsonl') };
}

test('reads only with explicit workspace.read and records metadata-only evidence', () => {
  const f = fixture();
  try {
    const out = executePlan({ workspace: f.root, ledgerPath: f.ledger, capabilities: ['workspace.read'], sessionPolicy: allowedPolicy,
      plan: [{ id: 'read-1', type: 'read_file', path: 'docs/brief.txt' }], timestamp: () => '2026-12-22T00:00:00.000Z' });
    assert.equal(out.results[0].content, 'bounded objective');
    const ledger = fs.readFileSync(path.join(f.root, f.ledger), 'utf8');
    assert.ok(ledger.includes('read-1'));
    assert.ok(!ledger.includes('bounded objective'));
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('creates a new artifact only under the dedicated directory with explicit capability', () => {
  const f = fixture();
  try {
    const out = executePlan({ workspace: f.root, ledgerPath: f.ledger, capabilities: ['artifact.create'], sessionPolicy: allowedPolicy,
      plan: [{ id: 'write-1', type: 'create_artifact', path: ARTIFACT_ROOT + '/launch-note.txt', content: 'launch milestone' }] });
    assert.equal(out.results[0].status, 'completed');
    assert.equal(fs.readFileSync(path.join(f.root, ARTIFACT_ROOT, 'launch-note.txt'), 'utf8'), 'launch milestone');
    assert.equal(fs.statSync(path.join(f.root, ARTIFACT_ROOT, 'launch-note.txt')).mode & 0o777, 0o600);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('abstains when capability is absent, path escapes, or operation is not allowlisted', () => {
  const f = fixture();
  try {
    const out = executePlan({ workspace: f.root, ledgerPath: f.ledger, capabilities: [], sessionPolicy: allowedPolicy,
      plan: [
        { id: 'no-read', type: 'read_file', path: 'docs/brief.txt' },
        { id: 'escape', type: 'create_artifact', path: '../outside.txt', content: 'x' },
        { id: 'shell', type: 'run_shell', command: 'echo unsafe' }
      ] });
    assert.deepEqual(out.results.map(x => x.status), ['abstained', 'abstained', 'abstained']);
    assert.equal(fs.existsSync(path.join(f.root, 'outside.txt')), false);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('rejects sensitive-looking paths and refuses to overwrite artifacts', () => {
  const f = fixture();
  try {
    const out = executePlan({ workspace: f.root, ledgerPath: f.ledger, capabilities: ['workspace.read', 'artifact.create'], sessionPolicy: allowedPolicy,
      plan: [
        { id: 'secret', type: 'read_file', path: 'docs/credentials.json' },
        { id: 'first', type: 'create_artifact', path: ARTIFACT_ROOT + '/same.txt', content: 'one' },
        { id: 'second', type: 'create_artifact', path: ARTIFACT_ROOT + '/same.txt', content: 'two' }
      ] });
    assert.equal(out.results[0].status, 'abstained');
    assert.equal(out.results[1].status, 'completed');
    assert.equal(out.results[2].status, 'abstained');
    assert.equal(fs.readFileSync(path.join(f.root, ARTIFACT_ROOT, 'same.txt'), 'utf8'), 'one');
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('rejects symlink traversal and ledger paths outside artifact directory', () => {
  const f = fixture();
  try {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'angelus-outside-'));
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'not for reading');
    fs.symlinkSync(outside, path.join(f.root, 'linked'), 'dir');
    const out = executePlan({ workspace: f.root, ledgerPath: f.ledger, capabilities: ['workspace.read'], sessionPolicy: allowedPolicy,
      plan: [{ id: 'symlink', type: 'read_file', path: 'linked/secret.txt' }] });
    assert.equal(out.results[0].status, 'abstained');
    assert.throws(() => executePlan({ workspace: f.root, ledgerPath: '../outside-ledger.jsonl', capabilities: [], sessionPolicy: allowedPolicy, plan: [] }), /path_denied|ledger_path_outside/);
    fs.rmSync(outside, { recursive: true, force: true });
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('fails closed before filesystem work when policy is missing, opted out, over budget, or sensitive work lacks local inference', () => {
  const f = fixture();
  try {
    const plan = [{ id: 'must-not-run', type: 'create_artifact', path: ARTIFACT_ROOT + '/blocked.txt', content: 'no' }];
    assert.throws(() => executePlan({ workspace: f.root, ledgerPath: f.ledger, capabilities: ['artifact.create'], plan }), /session_policy_invalid/);
    assert.throws(() => executePlan({ workspace: f.root, ledgerPath: f.ledger, capabilities: ['artifact.create'], sessionPolicy: { entries: [], preferences: { consentGranted: true, optOutRequested: true } }, plan }), /session_policy_denied:PAUSE/);
    assert.throws(() => executePlan({ workspace: f.root, ledgerPath: f.ledger, capabilities: ['artifact.create'], sessionPolicy: { entries: [], preferences: { consentGranted: true }, budget: { requestsUsed: 1, maxRequests: 1 } }, plan }), /session_policy_denied:PAUSE/);
    assert.throws(() => executePlan({ workspace: f.root, ledgerPath: f.ledger, capabilities: ['artifact.create'], sessionPolicy: { entries: [], preferences: { consentGranted: true }, sensitiveWork: true, localInference: { provider: 'remote', available: true } }, plan }), /session_policy_denied:ABSTAIN/);
    assert.equal(fs.existsSync(path.join(f.root, ARTIFACT_ROOT, 'blocked.txt')), false);
    assert.equal(fs.existsSync(path.join(f.root, f.ledger)), false);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('rejects capability names outside the executor allowlist', () => {
  const f = fixture();
  try {
    assert.throws(() => executePlan({ workspace: f.root, ledgerPath: f.ledger, capabilities: ['workspace.read', 'shell.execute'], sessionPolicy: allowedPolicy, plan: [] }), /capability_not_allowlisted/);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});
