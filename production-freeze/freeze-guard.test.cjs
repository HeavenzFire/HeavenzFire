'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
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
  assert.ok(manifest.allowedChanges.includes('.github/workflows/inference-mesh.yml'));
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

test('cutover amendment is bound to the prior manifest and its canonical digest', () => {
  const amendment = JSON.parse(fs.readFileSync(path.join(__dirname, 'amendments/cutover-burnin.v1.json'), 'utf8'));
  const copy = { ...amendment };
  delete copy.amendmentSha256;
  const canonical = value => value === null || typeof value !== 'object' ? JSON.stringify(value) : Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']' : '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  const actual = crypto.createHash('sha256').update(canonical(copy)).digest('hex');
  assert.equal(actual, amendment.amendmentSha256);
  assert.equal(amendment.priorManifestSha256, '4d199b38f8daff02bce5dabad5a17735d45d6b5e1bd2f6c4b26fc120319aa438');
  assert.deepEqual(amendment.allowlistedPaths, [".github/workflows/cold-start-cutover-burnin.yml","docs/cutover/COLD-START-BURNIN.md","src/cutover/cold-start-burnin.cjs","tests/cutover/cold-start-burnin.test.cjs"]);
});
