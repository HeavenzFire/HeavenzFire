'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createAgentHive } = require('./hive.cjs');
const { evaluateAutonomyAdmission } = require('../FieldCore/autonomy-core.cjs');
const { invokePeerLinkRuntime, validatePeerLinkUrl } = require('../PeerLink/peerlink-client.cjs');
const { runLiveSmoke } = require('../MicroSandbox/live-smoke.cjs');
const { loadPinnedIdentityProvider, createIdentityDispatchGate } = require('../../src/identity/deployment-provider.cjs');

function required(name) {
  const value = process.env[name];
  if (typeof value !== 'string' || !value.trim()) throw new Error('missing_required_environment:' + name);
  return value.trim();
}

/**
 * The cloud deployment has no cryptographically verified admission provider yet.
 * This adapter deliberately supplies an ABSTAIN-only context so the Hive can
 * initialize and explain the blocker without ever dispatching remote work.
 * Replace it only with a deployment-owned signed-evidence, approval, budget,
 * and isolation verifier; do not promote workflow metadata to trusted evidence.
 */
function createFailClosedAdmissionConfiguration(env = process.env) {
  return Object.freeze({
    autonomyPolicy: Object.freeze({
      allowActions: Object.freeze(['agent_hive_remote_inference']),
      denyActions: Object.freeze([]),
      riskByAction: Object.freeze({ agent_hive_remote_inference: 'external_effect' })
    }),
    resolveAdmissionContext: async () => ({
      evidence: { status: 'incomplete', refs: [] },
      approval: { status: 'pending' },
      safety: {
        enabled: env.HF_AUTONOMY_ENABLED === 'true',
        killSwitch: env.HF_AUTONOMY_KILL_SWITCH === 'false'
          ? false : env.HF_AUTONOMY_KILL_SWITCH === 'true' ? true : null,
        isolationVerified: false
      },
      budget: {
        remainingEnergyWh: Number(env.HF_CLOUD_REMAINING_ENERGY_WH),
        remainingRuntimeMs: Number(env.HF_CLOUD_REMAINING_RUNTIME_MS)
      },
      estimated: {
        energyWh: Number(env.HF_CLOUD_ROLE_ESTIMATED_ENERGY_WH),
        runtimeMs: Number(env.HF_CLOUD_ROLE_ESTIMATED_RUNTIME_MS)
      }
    })
  });
}

async function runCloudHive(identityProvider) {
  const goal = required('HF_CLOUD_GOAL');
  if (goal.length > 4000) throw new Error('goal_exceeds_4000_characters');
  if (process.env.HF_CLOUD_APPROVED !== 'true') throw new Error('explicit_cloud_execution_approval_required');

  const peerLinkUrl = required('HF_PEERLINK_URL');
  validatePeerLinkUrl(peerLinkUrl);
  const peerLinkToken = required('HF_PEERLINK_TOKEN');
  const model = process.env.HF_PEERLINK_MODEL || 'heavenzfire-fast';
  const configuredParallel = Number(process.env.HF_CLOUD_MAX_PARALLEL || 16);
  if (!Number.isInteger(configuredParallel) || configuredParallel < 1 || configuredParallel > 16) {
    throw new Error('HF_CLOUD_MAX_PARALLEL_must_be_1_to_16');
  }

  const healthResponse = await fetch(new URL('/health', peerLinkUrl), { redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!healthResponse.ok) throw new Error('peerlink_health_http_' + healthResponse.status);
  const health = await healthResponse.json();
  if (health.ok !== true || !Number.isInteger(health.peers_online) || health.peers_online < 1) {
    throw new Error('peerlink_has_no_online_workers');
  }
  const capacity = Math.min(configuredParallel, health.peers_online);
  const backend = {
    id: 'peerlink-hub',
    kind: 'remote',
    model,
    state: 'healthy',
    capabilities: ['chat'],
    maxParallel: capacity,
    priority: 10
  };

  let energyRemainingWh = Number(process.env.HF_CLOUD_REMAINING_ENERGY_WH);
  let runtimeRemainingMs = Number(process.env.HF_CLOUD_REMAINING_RUNTIME_MS);
  const energyPerRoleWh = Number(process.env.HF_CLOUD_ROLE_ESTIMATED_ENERGY_WH);
  const runtimePerRoleMs = Number(process.env.HF_CLOUD_ROLE_ESTIMATED_RUNTIME_MS);

  const approvalId = required('HF_CLOUD_APPROVAL_ID');
  const approvalActor = required('HF_CLOUD_APPROVAL_ACTOR');
  const cloudRunId = required('HF_CLOUD_RUN_ID');
  const admissionConfiguration = createFailClosedAdmissionConfiguration(process.env);
  const hive = createAgentHive({
    ...admissionConfiguration,
    maxParallel: configuredParallel,
    allowRemote: true,
    roleTimeoutMs: 180000,
    requireIdentityAuthorization: true,
    authorizeDispatch: createIdentityDispatchGate(identityProvider, async request => {
      const admission = evaluateAutonomyAdmission({
        action: 'agent_hive.role_inference',
        taskId: request.taskId,
        riskClass: 'external_effect',
        policy: {
          allowActions: ['agent_hive.role_inference'],
          denyActions: [],
          riskByAction: { 'agent_hive.role_inference': 'external_effect' }
        },
        // Workflow metadata is traceability, not cryptographic proof. Keep
        // admission closed until a signed approval/evidence verifier is deployed.
        evidence: { status: 'incomplete', refs: [] },
        approval: { status: 'pending' },
        safety: {
          enabled: process.env.HF_AUTONOMY_ENABLED === 'true',
          killSwitch: process.env.HF_AUTONOMY_KILL_SWITCH === 'false'
            ? false : process.env.HF_AUTONOMY_KILL_SWITCH === 'true' ? true : null,
          // A self-reported health flag is not a verifiable isolation attestation.
          isolationVerified: false
        },
        budget: {
          remainingEnergyWh: energyRemainingWh,
          remainingRuntimeMs: runtimeRemainingMs
        },
        estimated: {
          energyWh: energyPerRoleWh,
          runtimeMs: runtimePerRoleMs
        }
      });
      if (admission.decision === 1) {
        energyRemainingWh -= energyPerRoleWh;
        runtimeRemainingMs -= runtimePerRoleMs;
      }
      return { ...admission, taskId: request.taskId, approvalId };
    }),
    invokeRole: request => invokePeerLinkRuntime({
      agent: { id: request.roleId, objective: request.prompt.slice(0, 300) },
      goal,
      model: request.model,
      peerLinkUrl,
      peerLinkToken,
      prompt: request.prompt,
      maxTokens: 512,
      temperature: 0.2,
      timeoutMs: request.timeoutMs,
      pollIntervalMs: 500,
      taskId: 'hf-hive:' + request.taskId,
      idempotencyKey: 'hf-hive:' + request.taskId
    })
  });

  const report = await hive.run({
    goal,
    backends: [backend],
    requestedParallelism: configuredParallel,
    approved: true,
    approvalId
  });
  const sandboxResult = await runLiveSmoke({
    image: required('HF_MICROSANDBOX_IMAGE'),
    repo: path.resolve(__dirname, '..', '..')
  });

  const safeReport = {
    schema: report.schema,
    runId: report.runId,
    approvalId,
    approvalActor,
    cloudRunId,
    approvalProvenance: 'workflow_metadata_only_not_cryptographically_verified',
    identityTrustGeneration: identityProvider.trustGeneration,
    identityCheckpointRevision: identityProvider.checkpointRevision,
    state: report.state,
    verification: report.verification,
    modelOutputUnverified: report.modelOutputUnverified,
    peersOnline: health.peers_online,
    configuredParallelism: configuredParallel,
    effectiveParallelism: report.maxParallel,
    completedRoles: report.completedRoles,
    failedRoles: report.failedRoles,
    roleCount: report.roleCount,
    sandboxValidation: {
      passed: sandboxResult.passed,
      exitCode: sandboxResult.exitCode,
      image: sandboxResult.image,
      isolation: sandboxResult.isolation
    },
    assignments: report.plan.assignments,
    results: report.results.map(item => ({
      roleId: item.roleId,
      taskId: item.taskId,
      backendId: item.backendId,
      model: item.model,
      state: item.state,
      admission: item.admission || null,
      outputBytes: item.output ? Buffer.byteLength(item.output, 'utf8') : 0,
      outputSha256: item.output ? crypto.createHash('sha256').update(item.output).digest('hex') : null,
      error: item.error || null,
      modelOutputUnverified: true
    }))
  };
  const reportPath = process.env.HF_CLOUD_REPORT_PATH || path.join(os.tmpdir(), 'heavenzfire-agent-hive-report.json');
  await fs.writeFile(reportPath, JSON.stringify(safeReport, null, 2) + '\n', { mode: 0o600 });
  process.stdout.write(JSON.stringify({
    runId: safeReport.runId,
    state: safeReport.state,
    verification: safeReport.verification,
    peersOnline: safeReport.peersOnline,
    effectiveParallelism: safeReport.effectiveParallelism,
    completedRoles: safeReport.completedRoles,
    failedRoles: safeReport.failedRoles,
    roleCount: safeReport.roleCount,
    reportPath
  }, null, 2) + '\n');
  if (report.state !== 'completed' || report.failedRoles !== 0 || report.completedRoles !== report.roleCount) {
    throw new Error('cloud_hive_incomplete');
  }
}

async function main() {
  const identityProvider = await loadPinnedIdentityProvider({
    modulePath: required('HF_IDENTITY_PROVIDER_MODULE'),
    moduleSha256: required('HF_IDENTITY_PROVIDER_SHA256'),
    workspace: required('GITHUB_WORKSPACE')
  });
  try { await runCloudHive(identityProvider); }
  finally { await identityProvider.close(); }
}

const os = require('node:os');
if (require.main === module) {
  main().catch(error => {
    process.stderr.write('CLOUD_AGENT_HIVE_FAILED=' + String(error.message || error).slice(0, 240) + '\n');
    process.exitCode = 1;
  });
}

module.exports = { createFailClosedAdmissionConfiguration, runCloudHive, main };
