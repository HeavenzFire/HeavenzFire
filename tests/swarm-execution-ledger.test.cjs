'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { appendMany, verifyLedger, summaryExit, EXIT } = require('../tools/swarm/execution-ledger.cjs');

function tempLedger() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-ledger-'));
  return { dir, file: path.join(dir, 'ledger.jsonl') };
}
function dotEvents(count, prefix) {
  return Array.from({ length: count }, (_, i) => ({ type: 'dot', dotId: prefix + String(i + 1).padStart(5, '0') }));
}

test('append-only sequence and hash chain verify; appends resume monotonically', () => {
  const { dir, file } = tempLedger();
  try {
    appendMany(file, dotEvents(2, 'a-'));
    appendMany(file, [{ type: 'inference', inferenceId: 'inf-1', outcome: 'success', provider: 'fixture' }]);
    appendMany(file, [{ type: 'assignment', inferenceId: 'inf-1', dotId: 'a-00001' }]);
    const result = verifyLedger(file);
    assert.equal(result.entries, 4);
    assert.equal(result.dotsProcessed, 2);
    assert.equal(result.inferenceAttempts, 1);
    assert.equal(result.inferenceSuccesses, 1);
    assert.equal(result.inferenceAssignments, 1);
    assert.deepEqual(fs.readFileSync(file, 'utf8').trim().split('\n').map(x => JSON.parse(x).seq), [1, 2, 3, 4]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('tampering, truncation, duplicate dots, and false assignments fail closed', () => {
  const { dir, file } = tempLedger();
  try {
    appendMany(file, dotEvents(1, 'd-'));
    const original = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, original.replace('"dotId":"d-00001"', '"dotId":"d-99999"'));
    assert.throws(() => verifyLedger(file), /Digest mismatch/);
    fs.writeFileSync(file, original.slice(0, -1));
    assert.throws(() => verifyLedger(file), /partial append/);
    assert.throws(() => appendMany(file, [{ type: 'dot', dotId: 'd-00001' }]), /partial append/);
    fs.writeFileSync(file, '');
    assert.throws(() => appendMany(file, [{ type: 'assignment', inferenceId: 'missing', dotId: 'd-00001' }]), /previously successful/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('inference attempts, failures, and assignments are distinct honest counters', () => {
  const { dir, file } = tempLedger();
  try {
    appendMany(file, [
      { type: 'dot', dotId: 'd-1' },
      { type: 'inference', inferenceId: 'i-ok', outcome: 'success', provider: 'test-fixture' },
      { type: 'assignment', inferenceId: 'i-ok', dotId: 'd-1' },
      { type: 'inference', inferenceId: 'i-fail', outcome: 'failure', provider: 'test-fixture' }
    ]);
    const result = verifyLedger(file);
    assert.equal(result.dotsProcessed, 1);
    assert.equal(result.inferenceAttempts, 2);
    assert.equal(result.inferenceSuccesses, 1);
    assert.equal(result.inferenceFailures, 1);
    assert.equal(result.inferenceAssignments, 1);
    assert.equal(summaryExit(result, { expectDots: 1 }), EXIT.OK);
    assert.equal(summaryExit(result, { expectDots: 2 }), EXIT.INCOMPLETE);
    assert.equal(summaryExit(result, { requireInference: true }), EXIT.INFERENCE);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('10k dots, no inference path: actual append and full chain verification', () => {
  const { dir, file } = tempLedger();
  try {
    appendMany(file, dotEvents(10000, 'no-inference-'));
    const result = verifyLedger(file);
    assert.equal(result.dotsProcessed, 10000);
    assert.equal(result.inferenceAttempts, 0);
    assert.equal(result.inferenceSuccesses, 0);
    assert.equal(result.inferenceAssignments, 0);
    assert.equal(result.entries, 10000);
    assert.equal(summaryExit(result, { expectDots: 10000 }), EXIT.OK);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('10k dots, observed inference-result path: counts one attempt, not 10k', () => {
  const { dir, file } = tempLedger();
  try {
    const events = dotEvents(10000, 'inference-fixture-');
    events.push({ type: 'inference', inferenceId: 'fixture-inference-1', outcome: 'success', provider: 'test-fixture' });
    for (let i = 1; i <= 100; i++) events.push({ type: 'assignment', inferenceId: 'fixture-inference-1', dotId: 'inference-fixture-' + String(i).padStart(5, '0') });
    appendMany(file, events);
    const result = verifyLedger(file);
    assert.equal(result.dotsProcessed, 10000);
    assert.equal(result.inferenceAttempts, 1);
    assert.equal(result.inferenceSuccesses, 1);
    assert.equal(result.inferenceFailures, 0);
    assert.equal(result.inferenceAssignments, 100);
    assert.equal(result.entries, 10101);
    assert.equal(summaryExit(result, { expectDots: 10000, requireInference: true }), EXIT.OK);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});


test('launch-10k integration emits a verified 10k ledger without claiming inference', () => {
  const { spawnSync } = require('node:child_process');
  const launch = path.join(__dirname, '..', 'tools', 'swarm', 'launch-10k.cjs');
  const { dir } = tempLedger();
  try {
    const env = { ...process.env, OLLAMA_HOST: '', OLLAMA_MODEL: '', OLLAMA_SAMPLE_COUNT: '3' };
    const run = spawnSync(process.execPath, [launch, dir], { env, encoding: 'utf8', timeout: 60000 });
    assert.equal(run.status, 0, run.stderr);
    const receipt = JSON.parse(fs.readFileSync(path.join(dir, 'receipt.json'), 'utf8'));
    assert.equal(receipt.results.dotsProcessed, 10000);
    assert.equal(receipt.executionLedger.dotsProcessed, 10000);
    assert.equal(receipt.executionLedger.inferenceAttempts, 0);
    assert.equal(receipt.executionLedger.verified, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('launch-10k integration records observed Ollama attempts and assignments honestly', async () => {
  const http = require('node:http');
  const { spawnSync } = require('node:child_process');
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(req.url === '/api/tags'
        ? JSON.stringify({ models: [{ name: 'fixture-model' }] })
        : JSON.stringify({ response: '{"decision":"fixture"}' }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const { dir } = tempLedger();
  try {
    const launch = path.join(__dirname, '..', 'tools', 'swarm', 'launch-10k.cjs');
    const env = { ...process.env, OLLAMA_HOST: `http://127.0.0.1:${address.port}`, OLLAMA_MODEL: 'fixture-model', OLLAMA_SAMPLE_COUNT: '3' };
    const run = spawnSync(process.execPath, [launch, dir], { env, encoding: 'utf8', timeout: 60000 });
    assert.equal(run.status, 0, run.stderr);
    const receipt = JSON.parse(fs.readFileSync(path.join(dir, 'receipt.json'), 'utf8'));
    assert.equal(receipt.executionLedger.dotsProcessed, 10000);
    assert.equal(receipt.executionLedger.inferenceAttempts, 3);
    assert.equal(receipt.executionLedger.inferenceSuccesses, 3);
    assert.equal(receipt.executionLedger.inferenceFailures, 0);
    assert.equal(receipt.executionLedger.inferenceAssignments, 3);
    assert.equal(receipt.results.modelInferenceAttempts, 3);
    assert.equal(receipt.results.modelInferenceCount, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await new Promise(resolve => server.close(resolve));
  }
});
