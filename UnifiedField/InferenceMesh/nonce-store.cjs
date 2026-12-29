'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

function resolveStorePath(explicitPath) {
  const configured = explicitPath || process.env.HF_INFERENCE_NONCE_STORE;
  return path.resolve(configured || path.join(os.homedir(), '.heavenzfire', 'inference-nonces.jsonl'));
}

function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function consumeNonce(nonce, options = {}) {
  if (typeof nonce !== 'string' || !NONCE_PATTERN.test(nonce)) throw new Error('inference_receipt_nonce_invalid');
  const filePath = resolveStorePath(options.storePath);
  const parent = path.dirname(filePath);
  const lockPath = filePath + '.lock';
  const timeoutMs = Number.isSafeInteger(options.lockTimeoutMs) ? Math.max(100, Math.min(options.lockTimeoutMs, 30000)) : 5000;
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 });

  const deadline = Date.now() + timeoutMs;
  let locked = false;
  while (!locked) {
    try {
      fs.mkdirSync(lockPath, { mode: 0o700 });
      locked = true;
    } catch (error) {
      if (!error || error.code !== 'EEXIST') throw error;
      if (Date.now() >= deadline) throw new Error('inference_nonce_store_lock_timeout');
      pause(10);
    }
  }

  try {
    if (fs.existsSync(filePath) && fs.lstatSync(filePath).isSymbolicLink()) {
      throw new Error('inference_nonce_store_symlink_denied');
    }
    let contents = '';
    try { contents = fs.readFileSync(filePath, 'utf8'); }
    catch (error) { if (!error || error.code !== 'ENOENT') throw error; }
    if (contents && !contents.endsWith('\n')) throw new Error('inference_nonce_store_corrupt');
    const seen = new Set();
    for (const line of contents.split('\n')) {
      if (!line) continue;
      let record;
      try { record = JSON.parse(line); }
      catch { throw new Error('inference_nonce_store_corrupt'); }
      if (!record || typeof record.nonce !== 'string' || !NONCE_PATTERN.test(record.nonce) || seen.has(record.nonce)) {
        throw new Error('inference_nonce_store_corrupt');
      }
      seen.add(record.nonce);
    }
    if (seen.has(nonce)) throw new Error('inference_receipt_replay_detected');

    const record = JSON.stringify({ nonce, consumedAt: new Date().toISOString() }) + '\n';
    const fd = fs.openSync(filePath, 'a', 0o600);
    try {
      fs.writeFileSync(fd, record, { encoding: 'utf8' });
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    return true;
  } finally {
    if (locked) fs.rmdirSync(lockPath);
  }
}

module.exports = { consumeNonce, resolveStorePath };
