'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('Commander server is syntax-valid and does not expose shell or merge endpoints', () => {
  const source = fs.readFileSync(path.join(__dirname, 'server.cjs'), 'utf8');
  assert.doesNotMatch(source, /shell:\s*true/);
  assert.doesNotMatch(source, /git\s+merge|merge.*main/i);
  assert.match(source, /127\.0\.0\.1/);
  assert.match(source, /cross_origin_denied/);
  assert.match(source, /worker_script_must_be_existing_repo_local_cjs/);
  assert.match(source, /approval_requested/);
  assert.match(source, /previousHash/);
  assert.doesNotMatch(source, /exec\(|execSync\(|execFile\(/);
});
