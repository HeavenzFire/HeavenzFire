'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { runWorkstationRollbackDrill } = require('./dots-workstation-rollback-drill.cjs');

test('workstation rollback drill restores a persisted known-good local filesystem baseline', async () => {
  const report = await runWorkstationRollbackDrill();
  assert.equal(report.status, 'PASS');
  assert.equal(report.scope, 'isolated-temporary-local-filesystem-only');
  assert.equal(report.productionTargetTouched, false);
  assert.equal(report.publicExposure, false);
  assert.equal(report.paymentsEnabled, false);
  assert.equal(report.autonomousRemediation, false);
  assert.equal(report.baselineSha256, report.restoredSha256);
  assert.equal(fs.existsSync(report.statePath), true);
  assert.equal(fs.existsSync(report.baselinePath), true);
  assert.equal(fs.existsSync(report.reportPath), true);
  const state = JSON.parse(fs.readFileSync(report.statePath, 'utf8'));
  assert.equal(state.release, 'known-good-fixture');
  assert.equal(state.generation, 1);
  assert.equal(path.dirname(report.statePath), report.workspace);
});
