'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { canonical, sha256, verifySuppliedReceipt } = require('./supplied-receipt.cjs');

function fixture(nonce = crypto.randomBytes(18).toString('base64url')) {
  const pair = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const inputSha256 = sha256('nonce persistence test input');
  const output = 'signed test output';
  const outputSha256 = sha256(output);
  const provenance = { inputSha256, outputSha256, modelId: 'gemini-test', latencyMs: 21, tokenCount: 5 };
  const unsigned = { provider: 'Gemini', model: 'Gemini test', modelId: provenance.modelId, output,
    inputSha256, outputSha256, provenanceSha256: sha256(canonical(provenance)),
    latencyMs: 21, tokenCount: 5, assignments: 200, events: 2, nonce };
  return { publicKeyPem, receipt: { ...unsigned,
    signature: crypto.sign(null, Buffer.from(canonical(unsigned)), pair.privateKey).toString('base64') } };
}

function childVerify(item, storePath) {
  const script = `const fs=require('node:fs');const x=JSON.parse(fs.readFileSync(0,'utf8'));const v=require('./supplied-receipt.cjs');try{v.verifySuppliedReceipt(x.receipt,x.publicKeyPem,{nonceStorePath:x.storePath});process.exit(0)}catch(e){process.stderr.write(e.message);process.exit(2)}`;
  return spawn(process.execPath, ['-e', script], { cwd: __dirname, stdio: ['pipe', 'ignore', 'pipe'] , env: process.env });
}

test('nonce survives a verifier process restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-nonce-restart-'));
  const storePath = path.join(dir, 'nonces.jsonl');
  const item = fixture();
  const input = JSON.stringify({ ...item, storePath });
  const first = require('node:child_process').spawnSync(process.execPath, ['-e',
    `const fs=require('node:fs');const x=JSON.parse(fs.readFileSync(0,'utf8'));require('./supplied-receipt.cjs').verifySuppliedReceipt(x.receipt,x.publicKeyPem,{nonceStorePath:x.storePath})`],
    { cwd: __dirname, input, encoding: 'utf8' });
  assert.equal(first.status, 0, first.stderr);
  const second = require('node:child_process').spawnSync(process.execPath, ['-e',
    `const fs=require('node:fs');const x=JSON.parse(fs.readFileSync(0,'utf8'));try{require('./supplied-receipt.cjs').verifySuppliedReceipt(x.receipt,x.publicKeyPem,{nonceStorePath:x.storePath});process.exit(0)}catch(e){process.stderr.write(e.message);process.exit(2)}`],
    { cwd: __dirname, input, encoding: 'utf8' });
  assert.equal(second.status, 2);
  assert.match(second.stderr, /inference_receipt_replay_detected/);
  assert.equal(fs.readFileSync(storePath, 'utf8').trim().split('\n').length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('parallel verifier processes cannot consume the same nonce twice', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-nonce-race-'));
  const storePath = path.join(dir, 'nonces.jsonl');
  const item = fixture();
  const payload = JSON.stringify({ ...item, storePath });
  const script = `const fs=require('node:fs');const x=JSON.parse(fs.readFileSync(0,'utf8'));try{require('./supplied-receipt.cjs').verifySuppliedReceipt(x.receipt,x.publicKeyPem,{nonceStorePath:x.storePath});process.exit(0)}catch(e){process.stderr.write(e.message);process.exit(2)}`;
  const launch = () => new Promise(resolve => {
    const child = spawn(process.execPath, ['-e', script], { cwd: __dirname, stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.setEncoding('utf8'); child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('close', code => resolve({ code, stderr }));
    child.stdin.end(payload);
  });
  const results = await Promise.all([launch(), launch()]);
  assert.equal(results.filter(x => x.code === 0).length, 1);
  assert.equal(results.filter(x => x.code === 2 && /inference_receipt_replay_detected/.test(x.stderr)).length, 1);
  assert.equal(fs.readFileSync(storePath, 'utf8').trim().split('\n').length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('corrupt durable nonce state fails closed without accepting a receipt', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-nonce-corrupt-'));
  const storePath = path.join(dir, 'nonces.jsonl');
  fs.writeFileSync(storePath, '{bad json}\n', { mode: 0o600 });
  const item = fixture();
  assert.throws(() => verifySuppliedReceipt(item.receipt, item.publicKeyPem, { nonceStorePath: storePath }),
    /inference_nonce_store_corrupt/);
  fs.rmSync(dir, { recursive: true, force: true });
});
