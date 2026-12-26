'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createCanopySupervisor } = require('./supervisor.cjs');

function run(file) {
  return spawnSync(process.execPath, [path.join(__dirname, 'verify-ledger.cjs'), file], {
    encoding: 'utf8',
    timeout: 5000,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }
  });
}

test('CLI returns stable exit codes for missing, malformed, and valid synthetic ledgers', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-cli-'));
  const missing = path.join(dir, 'missing.jsonl');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const absent = run(missing);
  assert.equal(absent.status, 2);
  assert.deepEqual(JSON.parse(absent.stdout), { status: 'EMPTY', entries: 0, reason: 'ledger_missing' });

  const malformed = path.join(dir, 'malformed.jsonl');
  fs.writeFileSync(malformed, '{broken\n');
  const invalid = run(malformed);
  assert.equal(invalid.status, 1);
  assert.equal(JSON.parse(invalid.stdout).status, 'INVALID');

  const upstream = require('node:http').createServer((req, res) => { res.writeHead(200); res.end('ok'); });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const address = upstream.address();
  const supervisor = createCanopySupervisor({
    stateDir: dir,
    services: [{ id: 'fixture', url: 'http://127.0.0.1:' + address.port + '/' }]
  });
  try {
    await supervisor.runOnce();
    await supervisor.stop();
    const valid = run(supervisor.ledgerPath);
    assert.equal(valid.status, 0);
    const output = JSON.parse(valid.stdout);
    assert.equal(output.status, 'VALID');
    assert.equal(output.entries, 1);
    assert.match(output.head, /^[a-f0-9]{64}$/);
  } finally {
    await supervisor.stop();
    await new Promise(resolve => upstream.close(resolve));
  }
});

test('CLI rejects missing arguments with usage status and no ledger payload', () => {
  const result = spawnSync(process.execPath, [path.join(__dirname, 'verify-ledger.cjs')], {
    encoding: 'utf8',
    timeout: 5000
  });
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^usage:/);
});
