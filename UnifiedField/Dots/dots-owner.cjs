'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createDotsCore } = require('./dots-core.cjs');
const { createSignedCheckpoint, verifySignedCheckpoint } = require('./dots-checkpoint.cjs');

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonicalize(value[key]);
    return out;
  }
  return value;
}
function canonicalJson(value) { return JSON.stringify(canonicalize(value)); }
function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function env(name) {
  const value = process.env[name];
  if (!value) throw new Error(name + ' is required');
  return value;
}
function privateKey() {
  const file = path.resolve(env('HF_DOTS_OWNER_PRIVATE_KEY_FILE'));
  return crypto.createPrivateKey(fs.readFileSync(file, 'utf8'));
}
function sign(payload) {
  return crypto.sign(null, Buffer.from(canonicalJson(payload)), privateKey()).toString('base64');
}
function openJournal(journalPath) {
  const file = path.resolve(journalPath || '');
  if (!journalPath) throw new Error('journal path is required');
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Dots journal must be a regular file');
  const publicPem = crypto.createPublicKey(privateKey()).export({ type: 'spki', format: 'pem' });
  return createDotsCore({ journalPath: file, ownerPublicKeyPem: publicPem });
}
function localBase() {
  const base = new URL(process.env.HF_DOTS_URL || 'http://127.0.0.1:18799');
  if (base.protocol !== 'http:' || !['127.0.0.1', '::1', 'localhost'].includes(base.hostname)) {
    throw new Error('Dots owner client only permits a local loopback HTTP endpoint');
  }
  return base;
}
async function api(route, body) {
  const response = await fetch(new URL(route, localBase()), {
    method: 'POST',
    headers: { authorization: 'Bearer ' + env('HF_DOTS_TOKEN'), 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || result.error || 'Dots API request failed');
  return result;
}
async function main(argv = process.argv.slice(2)) {
  const [command, ...args] = argv;
  if (command === 'keygen') {
    const directory = path.resolve(args[0] || path.join(__dirname, 'owner-keys'));
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const pair = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    });
    const privatePath = path.join(directory, 'dots-owner-ed25519-private.pem');
    const publicPath = path.join(directory, 'dots-owner-ed25519-public.pem');
    fs.writeFileSync(privatePath, pair.privateKey, { mode: 0o600, flag: 'wx' });
    fs.writeFileSync(publicPath, pair.publicKey, { mode: 0o644, flag: 'wx' });
    process.stdout.write(JSON.stringify({ privateKeyPath: privatePath, publicKeyPath: publicPath, privateKeyPermissions: '0600', warning: 'Back up the private key securely; never commit or upload it.' }) + '\n');
    return;
  }
  if (command === 'checkpoint') {
    const [journalPath, outputPath] = args;
    if (!journalPath || !outputPath) throw new Error('Usage: node dots-owner.cjs checkpoint <journal-path> <output-file-outside-repo>');
    const core = openJournal(journalPath);
    let checkpoint;
    try { checkpoint = createSignedCheckpoint(core.status(), privateKey()); }
    finally { core.close(); }
    const target = path.resolve(outputPath);
    const repoRoot = path.resolve(__dirname, '..', '..');
    const relative = path.relative(repoRoot, target);
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) throw new Error('Checkpoint output must be outside the repository');
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.writeFileSync(target, JSON.stringify(checkpoint, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    process.stdout.write(JSON.stringify({ checkpointPath: target, sequence: checkpoint.sequence, headHash: checkpoint.headHash, signed: true, permissions: '0600' }) + '\n');
    return;
  }
  if (command === 'verify-checkpoint') {
    const [journalPath, checkpointPath] = args;
    if (!journalPath || !checkpointPath) throw new Error('Usage: node dots-owner.cjs verify-checkpoint <journal-path> <checkpoint-file>');
    const checkpoint = JSON.parse(fs.readFileSync(path.resolve(checkpointPath), 'utf8'));
    const core = openJournal(journalPath);
    let valid;
    try { valid = verifySignedCheckpoint(checkpoint, crypto.createPublicKey(privateKey()), core.status()); }
    finally { core.close(); }
    if (!valid) throw new Error('Signed checkpoint does not match the current verified journal head');
    process.stdout.write(JSON.stringify({ verified: true, sequence: checkpoint.sequence, headHash: checkpoint.headHash }) + '\n');
    return;
  }
  if (command === 'approve') {
    const [taskId, ...reasonParts] = args;
    const reason = reasonParts.join(' ').trim();
    if (!taskId || !reason) throw new Error('Usage: node dots-owner.cjs approve <task-id> <reason>');
    const response = await fetch(new URL('/v1/tasks', localBase()), { headers: { authorization: 'Bearer ' + env('HF_DOTS_TOKEN') } });
    if (!response.ok) throw new Error('Unable to read Dots tasks');
    const { tasks } = await response.json();
    const task = tasks.find(item => item.id === taskId);
    if (!task) throw new Error('Task not found');
    const digestSubject = { id: task.id, title: task.title, type: task.type, input: task.input, createdAt: task.createdAt, runAt: task.runAt };
    if (Object.prototype.hasOwnProperty.call(task, 'maxRetries')) digestSubject.maxRetries = task.maxRetries;
    const taskDigest = sha256(canonicalJson(digestSubject));
    const issuedAt = Date.now();
    const payload = {
      domain: 'heavenzfire.dots.task-approval.v1',
      taskId,
      taskDigest,
      approvedBy: 'local-owner',
      reason,
      issuedAt,
      expiresAt: issuedAt + 60000
    };
    const result = await api('/v1/tasks/' + encodeURIComponent(taskId) + '/approve', { ...payload, signature: sign(payload) });
    process.stdout.write(JSON.stringify({ taskId, status: result.task.status, signed: true }) + '\n');
    return;
  }
  if (command === 'pause' || command === 'resume') {
    const reason = args.join(' ').trim();
    if (!reason) throw new Error('Usage: node dots-owner.cjs ' + command + ' <reason>');
    const issuedAt = Date.now();
    const payload = {
      domain: 'heavenzfire.dots.owner-control.v1',
      action: command,
      reason,
      issuedAt,
      expiresAt: issuedAt + 60000
    };
    const result = await api('/v1/control/run-state', { ...payload, signature: sign(payload) });
    process.stdout.write(JSON.stringify({ paused: result.control.paused, signed: true, issuedAt }) + '\n');
    return;
  }
  throw new Error('Commands: keygen [directory] | approve <task-id> <reason> | checkpoint <journal-path> <output-file> | verify-checkpoint <journal-path> <checkpoint-file> | pause <reason> | resume <reason>');
}
if (require.main === module) main().catch(error => {
  process.stderr.write(JSON.stringify({ error: String(error.message || error).slice(0, 300) }) + '\n');
  process.exitCode = 1;
});
module.exports = { main };
