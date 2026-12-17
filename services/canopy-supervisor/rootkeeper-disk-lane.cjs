'use strict';

// Read-only diagnostics and planning only. This module deliberately exposes no
// repair executor and performs no filesystem mutation of any kind.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const HASH = /^[a-f0-9]{64}$/;
function digest(data) { return crypto.createHash('sha256').update(data).digest('hex'); }
function absolutePath(value) { return typeof value === 'string' && path.isAbsolute(value); }
function verifyEvidenceFile(filePath, expectedHash) {
  if (!absolutePath(filePath) || !HASH.test(expectedHash || '')) return false;
  try {
    const before = fs.lstatSync(filePath);
    if (!before.isFile() || before.isSymbolicLink() || before.size > 64 * 1024 * 1024) return false;
    const data = fs.readFileSync(filePath);
    const after = fs.lstatSync(filePath);
    return before.dev === after.dev && before.ino === after.ino && before.size === after.size &&
      before.mtimeMs === after.mtimeMs && data.length === after.size && digest(data) === expectedHash;
  } catch { return false; }
}

function inspectTarget({ id, path: targetPath, expectedSha256, expectedBytes, maxBytes = 64 * 1024 * 1024 } = {}) {
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(id) ||
      !absolutePath(targetPath) || !HASH.test(expectedSha256 || '') ||
      !Number.isSafeInteger(expectedBytes) || expectedBytes < 0 ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 1 || expectedBytes > maxBytes) {
    return { id: id || null, state: 'BLOCKED', reason: 'diagnostic_input_invalid', readOnly: true };
  }
  try {
    const before = fs.lstatSync(targetPath);
    if (!before.isFile() || before.isSymbolicLink()) return { id, state: 'BLOCKED', reason: 'target_not_regular_file', readOnly: true };
    if (before.size > maxBytes) return { id, state: 'BLOCKED', reason: 'target_size_limit', readOnly: true };
    const data = fs.readFileSync(targetPath);
    const after = fs.lstatSync(targetPath);
    if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size ||
        before.mtimeMs !== after.mtimeMs || data.length !== after.size) {
      return { id, state: 'BLOCKED', reason: 'target_changed_during_inspection', readOnly: true };
    }
    const actualSha256 = digest(data);
    const valid = data.length === expectedBytes && actualSha256 === expectedSha256;
    return {
      id, state: valid ? 'INTEGRITY_OK' : 'INTEGRITY_MISMATCH',
      path: targetPath, expectedBytes, actualBytes: data.length,
      expectedSha256, actualSha256, readOnly: true
    };
  } catch {
    return { id, state: 'BLOCKED', reason: 'target_unavailable', readOnly: true };
  }
}

function buildDryRunRepairPlan({ diagnosis, backupEvidence, rollbackEvidence } = {}) {
  if (!diagnosis || diagnosis.state !== 'INTEGRITY_MISMATCH' ||
      !absolutePath(diagnosis.path) || !HASH.test(diagnosis.expectedSha256 || '') ||
      !HASH.test(diagnosis.actualSha256 || '') ||
      !backupEvidence || backupEvidence.verified !== true ||
      !absolutePath(backupEvidence.path) || backupEvidence.sha256 !== diagnosis.expectedSha256 ||
      !verifyEvidenceFile(backupEvidence.path, diagnosis.expectedSha256) ||
      !rollbackEvidence || rollbackEvidence.verified !== true ||
      !absolutePath(rollbackEvidence.path) || rollbackEvidence.sha256 !== diagnosis.actualSha256 ||
      !verifyEvidenceFile(rollbackEvidence.path, diagnosis.actualSha256)) {
    return {
      state: 'BLOCKED', dryRunOnly: true, writesPerformed: false,
      reason: 'backup_and_rollback_gates_not_satisfied', proposedOperations: []
    };
  }
  return {
    state: 'PLAN_READY', dryRunOnly: true, writesPerformed: false,
    target: diagnosis.path, expectedSha256: diagnosis.expectedSha256,
    observedSha256: diagnosis.actualSha256,
    backup: { path: backupEvidence.path, sha256: backupEvidence.sha256 },
    rollback: { path: rollbackEvidence.path, sha256: rollbackEvidence.sha256 },
    proposedOperations: [{ operation: 'restore_from_verified_backup', executable: false }],
    executionAvailable: false
  };
}

module.exports = { inspectTarget, buildDryRunRepairPlan, digest };
