#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { buildAttestation, canonical } = require('./runner-attestation.cjs');
const env = { RUNNER_NAME: 'ephemeral-test', RUNNER_OS: 'Linux', RUNNER_ARCH: 'X64', GITHUB_RUN_ID: 'test-1', GITHUB_SHA: 'abc123' };
const supplied = JSON.stringify({ status: 'success', resultId: 'external-result-001', inferenceEvents: 1, assignments: 100 });
const receipt = buildAttestation(supplied, env, new Date('2026-12-29T18:00:00.000Z'));
assert.equal(receipt.suppliedResult.inferenceEvents, 1);
assert.equal(receipt.suppliedResult.assignments, 100);
assert.equal(receipt.policy.inferenceInvokedByAttestor, false);
assert.equal(receipt.policy.secretsIncluded, false);
assert.equal(receipt.runner.name, 'ephemeral-test');
assert.match(receipt.environment.sha256, /^[a-f0-9]{64}$/);
const payload = Buffer.from(canonical({
  schema: receipt.schema, createdAt: receipt.createdAt, runner: receipt.runner,
  environment: receipt.environment, suppliedResult: receipt.suppliedResult, policy: receipt.policy
}));
assert.equal(crypto.verify(null, payload, receipt.signature.publicKey, Buffer.from(receipt.signature.value, 'base64')), true);
assert.throws(() => buildAttestation('', env), /supplied inference result/);
assert.throws(() => buildAttestation(JSON.stringify({status:'success',resultId:'x',inferenceEvents:0,assignments:100}), env), /must attest/);
assert.throws(() => buildAttestation(JSON.stringify({status:'success',resultId:'x',inferenceEvents:1,assignments:99}), env), /must attest/);
assert.throws(() => buildAttestation(JSON.stringify({status:'success',inferenceEvents:1,assignments:100}), env), /must attest/);
process.stdout.write('runner-attestation tests: PASS\n');
