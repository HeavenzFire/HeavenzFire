#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}
function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function buildAttestation(raw, env = process.env, now = new Date()) {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('a supplied inference result is required');
  let supplied;
  try { supplied = JSON.parse(raw); } catch { throw new Error('supplied inference result must be valid JSON'); }
  if (!supplied || supplied.status !== 'success' ||
      supplied.inferenceEvents !== 1 || supplied.assignments !== 100 ||
      typeof supplied.resultId !== 'string' || !supplied.resultId.trim()) {
    throw new Error('supplied result must attest status=success, inferenceEvents=1, assignments=100, and resultId');
  }
  const safeEnv = {};
  for (const key of ['RUNNER_NAME','RUNNER_OS','RUNNER_ARCH','ImageOS','ImageVersion','GITHUB_RUN_ID','GITHUB_RUN_ATTEMPT','GITHUB_SHA','GITHUB_WORKFLOW']) {
    if (env[key]) safeEnv[key] = String(env[key]);
  }
  const evidence = {
    schema: 'heavenzfire.runner-attestation.v1',
    createdAt: now.toISOString(),
    runner: {
      name: safeEnv.RUNNER_NAME || 'local-sandbox',
      os: safeEnv.RUNNER_OS || process.platform,
      arch: safeEnv.RUNNER_ARCH || process.arch
    },
    environment: { fields: safeEnv, sha256: sha256(canonical(safeEnv)) },
    suppliedResult: {
      resultId: supplied.resultId,
      status: supplied.status,
      inferenceEvents: supplied.inferenceEvents,
      assignments: supplied.assignments,
      sha256: sha256(canonical(supplied))
    },
    policy: { source: 'dispatch-supplied-result-only', secretsIncluded: false, inferenceInvokedByAttestor: false }
  };
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const payload = Buffer.from(canonical(evidence));
  const signature = crypto.sign(null, payload, privateKey).toString('base64');
  return {
    ...evidence,
    signature: {
      algorithm: 'Ed25519',
      publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
      value: signature,
      payloadSha256: sha256(payload)
    }
  };
}
function main() {
  try {
    const raw = process.env.SUPPLIED_INFERENCE_RESULT;
    const out = process.argv[2] || path.join('artifacts', 'runner-attestation.json');
    const receipt = buildAttestation(raw);
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(receipt, null, 2) + '\n', { flag: 'w' });
    process.stdout.write(JSON.stringify({ status: 'attested', output: out, environmentHash: receipt.environment.sha256, inferenceEvents: receipt.suppliedResult.inferenceEvents, assignments: receipt.suppliedResult.assignments }) + '\n');
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    process.exitCode = 2;
  }
}
if (require.main === module) main();
module.exports = { buildAttestation, canonical };
