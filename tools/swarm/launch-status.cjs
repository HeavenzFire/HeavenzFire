#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const EXPECTED_RUN_IDS = ['52524194526', '52151447337'];
const [artifactDir = './artifacts/launch-10k', statusPath = './artifacts/launch-status-runs.json'] = process.argv.slice(2);

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function verifyReceipt(dir) {
  const receiptPath = path.join(dir, 'receipt.json');
  const signaturePath = path.join(dir, 'receipt.sig');
  const publicKeyPath = path.join(dir, 'receipt-public-key.pem');
  const verificationPath = path.join(dir, 'receipt-verification.json');
  const payload = fs.readFileSync(receiptPath);
  const receipt = JSON.parse(payload.toString('utf8'));
  const verification = readJson(verificationPath);
  const signature = Buffer.from(fs.readFileSync(signaturePath, 'utf8').trim(), 'base64');
  const publicKey = fs.readFileSync(publicKeyPath, 'utf8');
  const digest = sha256(payload);
  const signatureValid = crypto.verify(null, payload, publicKey, signature);
  const results = receipt.results || {};
  const valid = ['heavenzfire.dots.logical-execution-receipt.v2', 'heavenzfire.dots.logical-execution-receipt.v3'].includes(receipt.schema) &&
    results.dotsProcessed === 10000 &&
    results.tasksExecuted === 10000 &&
    results.votesCast === 30000 &&
    results.consensusPassed === 10000 &&
    results.consensusRejected === 0 &&
    results.errors === 0 &&
    verification.sha256 === digest &&
    verification.sha256Verified === true &&
    verification.ed25519SignatureVerified === true &&
    verification.hashChainVerified === true &&
    verification.registryVerified === true &&
    signatureValid;
  return {
    valid,
    sha256: digest,
    signatureValid,
    results: {
      dotsProcessed: results.dotsProcessed || 0,
      tasksExecuted: results.tasksExecuted || 0,
      votesCast: results.votesCast || 0,
      consensusPassed: results.consensusPassed || 0,
      consensusRejected: results.consensusRejected || 0,
      errors: results.errors ?? null,
      modelInferenceCount: results.modelInferenceCount ?? 0
    }
  };
}

function main() {
  let receipt;
  let input;
  try {
    receipt = verifyReceipt(artifactDir);
    input = readJson(statusPath);
  } catch (error) {
    const output = {
      schema: 'heavenzfire.launch-status.v1',
      status: 'blocked',
      exitCode: 2,
      reason: String(error && error.message || error),
      expectedRunIds: EXPECTED_RUN_IDS
    };
    process.stdout.write(JSON.stringify(output, null, 2) + '\n');
    process.exitCode = 2;
    return;
  }

  const supplied = new Map((Array.isArray(input.runs) ? input.runs : []).map(run => [String(run.id), run]));
  const runs = EXPECTED_RUN_IDS.map(id => {
    const run = supplied.get(id);
    return run ? {
      id,
      status: String(run.status || '').toLowerCase(),
      conclusion: run.conclusion == null ? null : String(run.conclusion).toLowerCase(),
      url: run.url || null
    } : { id, status: 'missing', conclusion: null, url: null };
  });

  const terminalBad = runs.some(run =>
    ['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure', 'stale'].includes(run.conclusion) ||
    ['completed_failure', 'failed'].includes(run.status)
  );
  const allSuccessful = runs.every(run => run.status === 'completed' && run.conclusion === 'success');
  const allPresent = runs.every(run => run.status !== 'missing');
  let status, exitCode, reason;
  if (!receipt.valid || terminalBad || !allPresent) {
    status = 'blocked';
    exitCode = 2;
    reason = !receipt.valid ? 'signed logical execution receipt failed validation' :
      terminalBad ? 'one or more hosted workflow runs concluded unsuccessfully' :
      'one or more required workflow run IDs are absent from status input';
  } else if (allSuccessful) {
    status = 'launched';
    exitCode = 0;
    reason = 'receipt verified and both hosted workflow runs completed successfully';
  } else if (runs.some(run => ['queued', 'in_progress', 'requested', 'waiting', 'pending'].includes(run.status)) &&\n      runs.every(run => ['queued', 'in_progress', 'requested', 'waiting', 'pending'].includes(run.status) ||\n        (run.status === 'completed' && run.conclusion === 'success'))) {
    status = 'queued';
    exitCode = 1;
    reason = 'receipt verified; one or more hosted workflow runs are still queued or running';
  } else {
    status = 'blocked';
    exitCode = 2;
    reason = 'hosted workflow run state is not a recognized launch-ready or queued state';
  }

  const output = {
    schema: 'heavenzfire.launch-status.v1',
    status,
    exitCode,
    reason,
    receipt,
    runs,
    expectedRunIds: EXPECTED_RUN_IDS
  };
  process.stdout.write(JSON.stringify(output, null, 2) + '\n');
  process.exitCode = exitCode;
}

main();
