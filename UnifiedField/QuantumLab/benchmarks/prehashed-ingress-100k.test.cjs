'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

test('prehashed ingress benchmark preserves all rows and rejects a forged key', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'prehashed-ingress-100k.cjs')], {
    encoding: 'utf8', timeout: 120000, maxBuffer: 2 * 1024 * 1024
  });
  assert.equal(r.status, 0, r.stderr);
  const x = JSON.parse(r.stdout);
  assert.equal(x.taskCount, 100000);
  assert.equal(x.correctness.baselineRows, 100000);
  assert.equal(x.correctness.prehashedRows, 100000);
  assert.equal(x.measured.forgeryRejected, true);
  assert.equal(x.security.sampledVerification, false);
  assert.equal(x.security.unsignedClientKeyTrusted, false);
  assert.ok(Number.isFinite(x.measured.serverFillSpeedup));
  assert.ok(Number.isFinite(x.measured.endToEndSpeedup));
});
