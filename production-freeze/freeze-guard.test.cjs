'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { digestManifest, verifyInventory, evaluateFreeze } = require('./freeze-guard.cjs');

const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));

test('manifest inventory covers every PR from 440 through 468 exactly once', () => {
  assert.doesNotThrow(() => verifyInventory(manifest));
  assert.equal(manifest.mergedSlices.length, 26);
  assert.equal(manifest.superseded.length, 3);
});

test('manifest SHA-256 is deterministic and matches the sealed value', () => {
  assert.equal(digestManifest(manifest), manifest.manifestSha256);
  assert.equal(digestManifest(JSON.parse(JSON.stringify(manifest))), manifest.manifestSha256);
});

test('freeze guard accepts only explicitly listed changed paths', () => {
  const result = evaluateFreeze(manifest, manifest.allowedChanges);
  assert.equal(result.ok, true);
  assert.equal(result.unlisted.length, 0);
});

test('freeze guard rejects any unlisted changed path', () => {
  const result = evaluateFreeze(manifest, ['production-freeze/README.md', 'src/unapproved.cjs']);
  assert.equal(result.ok, false);
  assert.deepEqual(result.unlisted, ['src/unapproved.cjs']);
});

test('freeze guard rejects tampered manifest hashes and unsafe paths', () => {
  const tampered = { ...manifest, release: 'tampered' };
  assert.throws(() => evaluateFreeze(tampered, []), /sha256_mismatch/);
  assert.throws(() => evaluateFreeze(manifest, ['../escape']), /path_invalid/);
});
