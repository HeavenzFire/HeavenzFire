'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { createDotsCore } = require('./dots-core.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dots-owner-checkpoint-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pair = crypto.generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' }
  });
  const privatePath = path.join(root, 'owner-private.pem');
  fs.writeFileSync(privatePath, pair.privateKey, { mode: 0o600, flag: 'wx' });
  const journalPath = path.join(root, 'dots.jsonl');
  const core = createDotsCore({ journalPath, ownerPublicKeyPem: pair.publicKey });
  core.close();
  const checkpointPath = path.join(root, 'checkpoint.json');
  const env = { ...process.env, HF_DOTS_OWNER_PRIVATE_KEY_FILE: privatePath };
  const cli = path.join(__dirname, 'dots-owner.cjs');
  return { root, journalPath, checkpointPath, env, cli };
}

function run(f, ...args) {
  return spawnSync(process.execPath, [f.cli, ...args], { env: f.env, encoding: 'utf8' });
}

test('owner CLI creates a protected checkpoint and verifies it against the journal', t => {
  const f = fixture(t);
  const created = run(f, 'checkpoint', f.journalPath, f.checkpointPath);
  assert.equal(created.status, 0, created.stderr);
  assert.equal(fs.existsSync(f.checkpointPath), true);
  assert.equal(run(f, 'verify-checkpoint', f.journalPath, f.checkpointPath).status, 0);
});

test('owner CLI refuses stale or tampered checkpoint state', t => {
  const f = fixture(t);
  assert.equal(run(f, 'checkpoint', f.journalPath, f.checkpointPath).status, 0);
  const checkpoint = JSON.parse(fs.readFileSync(f.checkpointPath, 'utf8'));
  checkpoint.headHash = 'f'.repeat(64);
  fs.writeFileSync(f.checkpointPath, JSON.stringify(checkpoint), 'utf8');
  const verified = run(f, 'verify-checkpoint', f.journalPath, f.checkpointPath);
  assert.notEqual(verified.status, 0);
});
