'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compareFrames } = require('../visual-diff.cjs');

const frame = data => ({ width: 2, height: 1, data: Buffer.from(data) });

test('identical RGBA screenshots compare equal', () => {
  const result = compareFrames(frame([0, 0, 0, 255, 255, 255, 255, 255]), frame([0, 0, 0, 255, 255, 255, 255, 255]));
  assert.equal(result.equal, true);
  assert.equal(result.passed, true);
  assert.equal(result.differentPixels, 0);
});

test('visual diff reports changed pixels and tolerance budget', () => {
  const reference = frame([0, 0, 0, 255, 255, 255, 255, 255]);
  const actual = frame([0, 0, 4, 255, 255, 0, 255, 255]);
  const strict = compareFrames(reference, actual);
  assert.equal(strict.differentPixels, 2);
  assert.equal(strict.passed, false);
  const tolerant = compareFrames(reference, actual, { channelTolerance: 4, maxDifferentPixels: 1 });
  assert.equal(tolerant.differentPixels, 1);
  assert.equal(tolerant.passed, true);
});

test('dimension mismatch is an explicit non-compatible result', () => {
  const result = compareFrames(frame([0, 0, 0, 255, 0, 0, 0, 255]), { width: 1, height: 1, data: Buffer.from([0, 0, 0, 255]) });
  assert.equal(result.compatible, false);
  assert.equal(result.reason, 'dimension_mismatch');
});

test('invalid screenshot buffers are rejected', () => {
  assert.throws(() => compareFrames(frame([0]), frame([0])), /width \* height/);
});
