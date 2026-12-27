'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { applyVisionAbstention, SEMANTIC_LIMITATION } = require('./vision-abstain.cjs');

test('face geometry never becomes an identity assertion', () => {
  const result = applyVisionAbstention({ ok: true, face_count: 1, faces: [{ x: 1, y: 2, w: 30, h: 30 }] });
  assert.equal(result.face_count, 1);
  assert.equal(result.semanticDecision, 'ABSTAIN');
  assert.equal(result.semanticCapabilities.identity, 'unsupported');
});

test('person boxes never become scene or intent understanding', () => {
  const result = applyVisionAbstention({ ok: true, person_count: 1, people: [{ x: 2, y: 3, w: 20, h: 40 }] });
  assert.equal(result.semanticDecision, 'ABSTAIN');
  assert.equal(result.semanticCapabilities.sceneUnderstanding, 'unsupported');
  assert.equal(result.semanticCapabilities.intent, 'unsupported');
});

test('caller-supplied semantic acceptance is overwritten with abstention', () => {
  const result = applyVisionAbstention({ ok: true, semanticDecision: 'ACCEPT', semanticCapabilities: { identity: 'verified' } });
  assert.equal(result.semanticDecision, 'ABSTAIN');
  assert.equal(result.semanticCapabilities.identity, 'unsupported');
  assert.equal(result.semanticReason, SEMANTIC_LIMITATION);
});

test('detector failures remain failures and semantic abstentions', () => {
  const result = applyVisionAbstention({ ok: false, error: 'camera_unavailable' });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'camera_unavailable');
  assert.equal(result.semanticDecision, 'ABSTAIN');
});

test('invalid detector payload fails closed', () => {
  const result = applyVisionAbstention(null);
  assert.equal(result.ok, false);
  assert.equal(result.error, 'invalid_vision_result');
  assert.equal(result.semanticDecision, 'ABSTAIN');
});
