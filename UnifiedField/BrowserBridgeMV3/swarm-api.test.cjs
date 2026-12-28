'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { verifyLedger } = require('../FieldCore/evidence-ledger.cjs');
const { ROLE_IDS } = require('./fleet.cjs');
const { createOnlineCoordinator } = require('./online-coordinator.cjs');

function request(address, token, method, url, body) {
  const data = body === undefined ? '' : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: address.port,
      method,
      path: url,
      headers: {
        authorization: 'Bearer ' + token,
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(data)
      }
    }, res => {
      let raw = '';
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(raw) }));
    });
    req.on('error', reject);
    req.end(data);
  });
}

test('authenticated HTTP API runs gated 16-role work through cross-check and evidence grade', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-swarm-api-'));
  const token = 'swarm-api-test-' + 'x'.repeat(32);
  const coordinator = createOnlineCoordinator({
    token,
    port: 0,
    evidencePath: path.join(directory, 'evidence.jsonl')
  });
  const address = await coordinator.listen();
  t.after(async () => {
    await coordinator.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const workers = new Map();
  for (let index = 0; index < 10000 && workers.size < ROLE_IDS.length; index++) {
    const workerId = 'api-worker-' + index;
    const registration = await request(address, token, 'POST', '/v1/register', { workerId });
    assert.equal(registration.status, 200);
    workers.set(registration.body.data.roleId, workerId);
  }
  assert.equal(workers.size, ROLE_IDS.length);

  const admitted = await request(address, token, 'POST', '/v1/work', {
    work: {
      id: 'api-work-1',
      action: 'defensive.analysis',
      payload: 'bounded task for integration coverage',
      evidence: { status: 'verified', refs: ['test:source'] }
    }
  });
  assert.equal(admitted.status, 200);
  assert.equal(admitted.body.data.accepted, true);

  for (const roleId of ROLE_IDS) {
    const workerId = workers.get(roleId);
    const claim = await request(address, token, 'POST', '/v1/claim', { workerId });
    assert.equal(claim.status, 200);
    assert.equal(claim.body.data.roleId, roleId);
    const artifactHash = crypto.createHash('sha256').update(roleId).digest('hex');
    const ack = await request(address, token, 'POST', '/v1/ack', {
      workerId,
      taskId: 'api-work-1',
      artifactHash,
      summary: 'Role output receipt'
    });
    assert.equal(ack.status, 200);
  }

  for (const reviewerRole of ['test-engineer', 'security-reviewer', 'adversarial-verifier', 'evidence-auditor']) {
    const review = await request(address, token, 'POST', '/v1/review', {
      taskId: 'api-work-1',
      reviewerId: workers.get(reviewerRole),
      targetRoleId: 'builder',
      verdict: 'true',
      score: 90,
      summary: 'Independent check'
    });
    assert.equal(review.status, 200);
  }
  const grade = await request(address, token, 'POST', '/v1/grade', { taskId: 'api-work-1' });
  assert.equal(grade.status, 200);
  assert.equal(grade.body.data.grade, 'true');
  assert.equal(verifyLedger(path.join(directory, 'evidence.jsonl')).count, 38);
});

test('task admission fails closed when the append-only evidence path is not configured', async t => {
  const token = 'swarm-api-test-' + 'y'.repeat(32);
  const coordinator = createOnlineCoordinator({ token, port: 0, evidencePath: '' });
  const address = await coordinator.listen();
  t.after(() => coordinator.close());
  const response = await request(address, token, 'POST', '/v1/work', {
    work: {
      id: 'no-ledger',
      action: 'defensive.analysis',
      payload: 'must not be admitted',
      evidence: { status: 'verified', refs: ['test:source'] }
    }
  });
  assert.equal(response.status, 503);
  assert.equal(response.body.error.code, 'EVIDENCE_STORE_UNCONFIGURED');
});
