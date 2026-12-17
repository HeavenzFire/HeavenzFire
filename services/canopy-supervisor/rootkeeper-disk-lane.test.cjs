'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { inspectTarget, buildDryRunRepairPlan, digest } = require('./rootkeeper-disk-lane.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rootkeeper-disk-fixture-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const target = path.join(root, 'synthetic-target.bin');
  const backup = path.join(root, 'synthetic-backup.bin');
  const rollback = path.join(root, 'synthetic-rollback.bin');
  fs.writeFileSync(target, Buffer.from('synthetic-corrupt-fixture'));
  fs.writeFileSync(backup, Buffer.from('synthetic-known-good-fixture'));
  fs.writeFileSync(rollback, Buffer.from('synthetic-corrupt-fixture'));
  return { root, target, backup, rollback };
}

test('diagnostics verify a synthetic file without modifying it', t => {
  const f = fixture(t), before = fs.readFileSync(f.target);
  const result = inspectTarget({ id: 'fixture', path: f.target, expectedSha256: digest(before), expectedBytes: before.length });
  assert.equal(result.state, 'INTEGRITY_OK');
  assert.deepEqual(fs.readFileSync(f.target), before);
});
test('detects integrity mismatch without attempting repair', t => {
  const f = fixture(t), bytes = fs.readFileSync(f.backup);
  const result = inspectTarget({ id: 'fixture', path: f.target, expectedSha256: digest(bytes), expectedBytes: bytes.length });
  assert.equal(result.state, 'INTEGRITY_MISMATCH');
  assert.equal(result.readOnly, true);
});
test('blocks symlink targets and malformed paths', t => {
  const f = fixture(t), link = path.join(f.root, 'target-link');
  try { fs.symlinkSync(f.target, link); } catch { return; }
  const result = inspectTarget({ id: 'fixture', path: link, expectedSha256: 'a'.repeat(64), expectedBytes: 1 });
  assert.equal(result.state, 'BLOCKED');
  assert.equal(inspectTarget({ id: 'fixture', path: 'relative.bin', expectedSha256: 'a'.repeat(64), expectedBytes: 1 }).state, 'BLOCKED');
});
test('dry-run plan requires independently verified backup and rollback evidence', t => {
  const f = fixture(t), expected = fs.readFileSync(f.backup), observed = fs.readFileSync(f.target);
  const diagnosis = inspectTarget({ id: 'fixture', path: f.target, expectedSha256: digest(expected), expectedBytes: expected.length });
  const plan = buildDryRunRepairPlan({
    diagnosis,
    backupEvidence: { verified: true, path: f.backup, sha256: digest(expected) },
    rollbackEvidence: { verified: true, path: f.rollback, sha256: digest(observed) }
  });
  assert.equal(plan.state, 'PLAN_READY');
  assert.equal(plan.dryRunOnly, true);
  assert.equal(plan.writesPerformed, false);
  assert.equal(plan.executionAvailable, false);
  assert.deepEqual(fs.readFileSync(f.target), observed);
});
test('blocks dry-run plan if either backup or rollback gate is missing', t => {
  const f = fixture(t), expected = fs.readFileSync(f.backup), observed = fs.readFileSync(f.target);
  const diagnosis = inspectTarget({ id: 'fixture', path: f.target, expectedSha256: digest(expected), expectedBytes: expected.length });
  const plan = buildDryRunRepairPlan({
    diagnosis, backupEvidence: { verified: true, path: f.backup, sha256: digest(expected) },
    rollbackEvidence: { verified: false, path: f.rollback, sha256: digest(observed) }
  });
  assert.equal(plan.state, 'BLOCKED');
  assert.deepEqual(plan.proposedOperations, []);
});
test('blocks mismatched backup hashes and never offers an executable operation', t => {
  const f = fixture(t), expected = fs.readFileSync(f.backup), observed = fs.readFileSync(f.target);
  const diagnosis = inspectTarget({ id: 'fixture', path: f.target, expectedSha256: digest(expected), expectedBytes: expected.length });
  const plan = buildDryRunRepairPlan({
    diagnosis, backupEvidence: { verified: true, path: f.backup, sha256: '0'.repeat(64) },
    rollbackEvidence: { verified: true, path: f.rollback, sha256: digest(observed) }
  });
  assert.equal(plan.state, 'BLOCKED');
  assert.equal(plan.executionAvailable, undefined);
});
