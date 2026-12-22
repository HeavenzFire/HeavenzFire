'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createReleaseRollback, digest } = require('./dots-release-rollback.cjs');

async function runWorkstationRollbackDrill(options = {}) {
  const parent = path.resolve(options.tempRoot || os.tmpdir());
  const workspace = fs.mkdtempSync(path.join(parent, 'heavenzfire-workstation-rollback-drill-'));
  const statePath = path.join(workspace, 'active-release.json');
  const baselinePath = path.join(workspace, 'known-good-baseline.json');
  const reportPath = path.join(workspace, 'rollback-drill-report.json');

  const writeState = value => fs.writeFileSync(statePath, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  const readState = () => JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const knownGood = {
    release: 'known-good-fixture',
    generation: 1,
    publicExposure: false,
    paymentsEnabled: false,
    autonomousRemediation: false
  };
  writeState(knownGood);

  const rollbackOptions = {
    snapshotPath: baselinePath,
    snapshot: async () => readState(),
    restore: async state => writeState(state),
    verify: async state => state.release === knownGood.release &&
      state.generation === knownGood.generation &&
      state.publicExposure === false &&
      state.paymentsEnabled === false &&
      state.autonomousRemediation === false
  };

  const capture = createReleaseRollback(rollbackOptions);
  const baseline = await capture.captureKnownGood('isolated-workstation-filesystem-drill');
  writeState({
    release: 'candidate-fixture',
    generation: 2,
    publicExposure: false,
    paymentsEnabled: false,
    autonomousRemediation: false
  });

  // Reconstruct the rollback controller to prove the persisted baseline is usable
  // after process/controller reconstruction, then restore and verify real files.
  const recovered = createReleaseRollback(rollbackOptions);
  if (!recovered.hasKnownGood()) throw new Error('workstation_drill_baseline_not_recovered');
  const rollback = await recovered.rollback();
  const finalState = readState();
  const verified = rollback.verified === true &&
    digest(finalState) === baseline.sha256 &&
    JSON.stringify(finalState) === JSON.stringify(knownGood);
  const report = {
    schema: 'heavenzfire.workstation-rollback-drill.v1',
    status: verified ? 'PASS' : 'FAIL',
    scope: 'isolated-temporary-local-filesystem-only',
    productionTargetTouched: false,
    publicExposure: false,
    paymentsEnabled: false,
    autonomousRemediation: false,
    baselineSha256: baseline.sha256,
    restoredSha256: digest(finalState),
    rollbackVerified: rollback.verified,
    workspace,
    statePath,
    baselinePath,
    reportPath
  };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  return Object.freeze(report);
}

if (require.main === module) {
  runWorkstationRollbackDrill().then(report => {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (report.status !== 'PASS') process.exitCode = 1;
  }).catch(error => {
    process.stderr.write(String(error && error.stack || error) + '\n');
    process.exitCode = 2;
  });
}

module.exports = { runWorkstationRollbackDrill };
