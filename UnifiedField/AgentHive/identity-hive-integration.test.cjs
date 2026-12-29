'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { ROLES } = require('../FieldCore/agent-role-registry.cjs');
const { RISK } = require('../FieldCore/autonomy-core.cjs');
const { createAgentHive } = require('./hive.cjs');
const { IdentityKeyring } = require('../../src/identity/index.cjs');
const {
  PURPOSE,
  createAtomicNonceStore,
  createIdentityDispatchAuthorizer,
  manifestDigest
} = require('../../src/identity/dispatch-authorization.cjs');

const POLICY = Object.freeze({
  allowActions: Object.freeze(['agent_hive_local_compute']),
  denyActions: Object.freeze([]),
  riskByAction: Object.freeze({ agent_hive_local_compute: RISK.COMPUTE })
});
const CONTEXT = Object.freeze({
  evidence: { status: 'verified', refs: ['sha256:identity-hive-integration-test'] },
  safety: { enabled: true, killSwitch: false, isolationVerified: true },
  budget: { remainingEnergyWh: 100, remainingRuntimeMs: 120000 },
  estimated: { energyWh: 1, runtimeMs: 1000 },
  approval: { status: 'not_required' }
});
const BACKENDS = Object.freeze([
  { id: 'identity-hive-local', kind: 'local', model: 'test-model', state: 'healthy',
    capabilities: ['chat'], maxParallel: 4, priority: 1 }
]);

async function createFixture(t, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-identity-hive-e2e-'));
  const keyring = IdentityKeyring.create(
    path.join(directory, 'identity.keyring.json'),
    'test-only identity integration passphrase',
    { identityId: 'hive-integration-worker' }
  );
  const manifest = keyring.publicManifest();
  const nonceStore = createAtomicNonceStore({ directory: path.join(directory, 'nonce-claims') });
  const attestations = new Map();
  const authorization = createIdentityDispatchAuthorizer({
    trustPins: { [manifest.identityId]: manifestDigest(manifest) },
    resolveCredential: async request => {
      let attestation = attestations.get(request.taskId);
      if (!attestation) {
        const statement = {
          runId: request.runId,
          taskId: request.taskId,
          roleId: request.roleId,
          backendId: request.backendId,
          model: request.model,
          approvalId: request.approvalId === undefined ? null : request.approvalId,
          goalDigest: request.goalDigest
        };
        if (options.mutateStatement) options.mutateStatement(statement);
        attestation = keyring.sign(statement, { purpose: PURPOSE, ttlMs: 60000 });
        attestations.set(request.taskId, attestation);
      }
      return { identityId: manifest.identityId, attestation };
    },
    resolveTrust: async () => ({ manifest, manifestSha256: manifestDigest(manifest) }),
    nonceStore
  });
  t.after(async () => {
    nonceStore.close();
    keyring.close();
    await fs.rm(directory, { recursive: true, force: true });
  });
  return { authorization };
}

function makeHive(authorization, invokeRole) {
  return createAgentHive({
    autonomyPolicy: POLICY,
    resolveAdmissionContext: async () => CONTEXT,
    requireIdentityAuthorization: true,
    authorizeDispatch: authorization,
    invokeRole
  });
}

test('real Ed25519 identity authorization gates Hive role invocation and nonce replay blocks rerun', async t => {
  const fixture = await createFixture(t);
  let invocations = 0;
  const hive = makeHive(fixture.authorization, async () => {
    invocations++;
    return { output: 'identity-authorized test result' };
  });
  const goal = 'end-to-end identity to Hive authorization';
  const first = await hive.run({ goal, backends: BACKENDS });
  assert.equal(first.completedRoles, ROLES.length);
  assert.equal(first.failedRoles, 0);
  assert.equal(invocations, ROLES.length);
  assert.ok(first.results.every(item => item.admission && item.admission.decision === 1));

  const callsAfterFirstRun = invocations;
  const replay = await hive.run({ goal, backends: BACKENDS });
  assert.equal(replay.completedRoles, 0);
  assert.equal(invocations, callsAfterFirstRun);
  assert.ok(replay.results.some(item => item.admission && item.admission.decision === 0));
});

test('real Ed25519 identity scope mismatch produces zero Hive worker invocations', async t => {
  const fixture = await createFixture(t, {
    mutateStatement(statement) { statement.backendId = 'unassigned-backend'; }
  });
  let invocations = 0;
  const hive = makeHive(fixture.authorization, async () => {
    invocations++;
    return { output: 'must never execute' };
  });
  const report = await hive.run({ goal: 'identity scope mismatch zero invocation', backends: BACKENDS });
  assert.equal(invocations, 0);
  assert.equal(report.completedRoles, 0);
  assert.ok(report.results.some(item => item.admission && item.admission.decision === 0));
});
