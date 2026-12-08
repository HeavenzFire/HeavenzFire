'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { deriveNextMeshTransition } = require('./inbox-lifecycle.cjs');

function task(status, approvalState = 'approved') {
  return { taskId: 'task-1', status, approvalState };
}
function mesh(status, type = 'hash_task') {
  return {
    task_id: 'mesh-1',
    source_task_id: 'task-1',
    status,
    type,
    result: { algorithm: 'iterated-sha256', rounds: 2, digest: 'a'.repeat(64) },
    error: null
  };
}
function dispatch() {
  return { taskId: 'task-1', meshTaskId: 'mesh-1', status: 'dispatched' };
}

test('durable dispatch ledger can recover a missed proposed-to-approved transition', () => {
  const next = deriveNextMeshTransition(task('proposed', 'pending'), mesh('queued'), dispatch());
  assert.equal(next.nextStatus, 'approved');
  assert.equal(next.approvalState, 'approved');
  assert.equal(next.evidenceItem.kind, 'approval_recovery');
});

test('approved proposal advances to running only when linked mesh task exists', () => {
  assert.equal(deriveNextMeshTransition(task('approved'), null, dispatch()), null);
  const next = deriveNextMeshTransition(task('approved'), mesh('running'), dispatch());
  assert.equal(next.nextStatus, 'running');
  assert.equal(next.evidenceItem.kind, 'mesh_dispatch');
});

test('completed hash task becomes completed with digest evidence', () => {
  const next = deriveNextMeshTransition(task('running'), mesh('completed'), dispatch());
  assert.equal(next.nextStatus, 'completed');
  assert.match(next.evidenceItem.summary, /digest=a{64}/);
});

test('completed model task is held for semantic review rather than marked complete', () => {
  const next = deriveNextMeshTransition(task('running'), mesh('completed', 'model_task'), dispatch());
  assert.equal(next.nextStatus, 'review_required');
  assert.match(next.evidenceItem.summary, /Semantic validation has not been established/);
});

test('failed mesh task becomes failed with bounded evidence', () => {
  const failed = { ...mesh('failed'), error: 'runtime exited' };
  const next = deriveNextMeshTransition(task('running'), failed, dispatch());
  assert.equal(next.nextStatus, 'failed');
  assert.match(next.evidenceItem.summary, /runtime exited/);
});

test('terminal or unrelated tasks are never advanced', () => {
  assert.equal(deriveNextMeshTransition(task('completed'), mesh('completed'), dispatch()), null);
  assert.equal(deriveNextMeshTransition(task('running'), mesh('completed'), { ...dispatch(), taskId: 'other' }), null);
  assert.equal(deriveNextMeshTransition(task('running'), mesh('completed'), { ...dispatch(), status: 'queued' }), null);
  assert.equal(deriveNextMeshTransition(task('running'), mesh('queued'), dispatch()), null);
});
