'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

test('InferenceMesh license report separates root source licenses from adapter/model/provider rights', () => {
  const script = path.join(__dirname, 'attest-inferencemesh-licenses.cjs');
  const run = spawnSync(process.execPath, [script, '--report-only'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const report = JSON.parse(run.stdout);
  assert.equal(report.status, 'PASS');
  assert.equal(report.checked, 8);
  assert.equal(report.repositoryLicenseUseAllowed, 4);
  assert.equal(report.adapterSourceUseAllowed, 0);
  assert.equal(report.adapterRightsPending, 8);
  assert.equal(report.modelUseAllowed, 0);
  assert.equal(report.modelRightsPending, 8);
  assert.equal(report.providerUseAllowed, 0);
  assert.equal(report.providerRightsPending, 4);
  assert.equal(report.thirdPartyRightsPending, 8);
  assert.equal(report.sourceAndModelLicenseSeparationVerified, true);
  assert.equal(report.adapterNoticeSeparationVerified, true);
  assert.equal(report.approvalScopeVerified, true);
  assert.equal(report.networkCalls, 0);
  assert.equal(report.modelPulls, 0);
  assert.equal(report.spendUsd, 0);
});
