'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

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
function resolveKeyDirectory(requestedPath) {
  const repositoryRoot = fs.realpathSync(path.resolve(__dirname, '../..'));
  const requested = path.resolve(requestedPath || path.join(os.homedir(), '.heavenzfire', 'dots-keys'));
  let existing = requested;
  while (!fs.existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) throw new Error('owner_key_directory_unresolvable');
    existing = parent;
  }
  const realExisting = fs.realpathSync(existing);
  const directory = path.resolve(realExisting, path.relative(existing, requested));
  const relative = path.relative(repositoryRoot, directory);
  const isInsideRepository = relative === '' ||
    (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
  if (isInsideRepository) throw new Error('owner_keys_must_be_outside_repository');
  return directory;
}

function privateKey() {
  const file = path.resolve(env('HF_DOTS_OWNER_PRIVATE_KEY_FILE'));
  return crypto.createPrivateKey(fs.readFileSync(file, 'utf8'));
}
function sign(payload) {
  return crypto.sign(null, Buffer.from(canonicalJson(payload)), privateKey()).toString('base64');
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
    const directory = resolveKeyDirectory(args[0]);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const pair = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    });
    const privatePath = path.join(directory, 'dots-owner-ed25519-private.pem');
    const publicPath = path.join(directory, 'dots-owner-ed25519-public.pem');
    fs.writeFileSync(privatePath, pair.privateKey, { mode: 0o600, flag: 'wx' });
    fs.writeFileSync(publicPath, pair.publicKey, { mode: 0o644, flag: 'wx' });
    const permissionNote = process.platform === 'win32'
      ? 'Windows ACL not verified by this script; restrict access to the current user'
      : '0600';
    const warning = process.platform === 'win32'
      ? 'Verify Windows ACLs on the key directory and private key; back up securely; never commit or upload the private key.'
      : 'Back up the private key securely; never commit or upload it.';
    process.stdout.write(JSON.stringify({
      privateKeyPath: privatePath,
      publicKeyPath: publicPath,
      privateKeyPermissions: permissionNote,
      directoryPermissions: process.platform === 'win32' ? 'Windows ACL not verified by this script' : '0700',
      warning
    }) + '\n');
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
    const taskDigest = sha256(canonicalJson({
      id: task.id, title: task.title, type: task.type, input: task.input,
      createdAt: task.createdAt, runAt: task.runAt
    }));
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
  throw new Error('Commands: keygen [directory] | approve <task-id> <reason> | pause <reason> | resume <reason>');
}
if (require.main === module) main().catch(error => {
  process.stderr.write(JSON.stringify({ error: String(error.message || error).slice(0, 300) }) + '\n');
  process.exitCode = 1;
});
module.exports = { main, resolveKeyDirectory };
