'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const COMMIT = /^[a-f0-9]{40}$/;
const HASH = /^[a-f0-9]{64}$/;
const REQUIRED = ['consensus', 'inferenceThroughput', 'controlCharacters', 'tests'];
const DAY = 24 * 60 * 60 * 1000;
function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new TypeError('non-JSON value');
    return encoded;
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
function verifyReceipt(receipt, publicKey, expectedCommit, now = Date.now()) {
  const fail = reason => ({ ok: false, reason });
  if (!receipt || typeof receipt !== 'object' || !receipt.payload) return fail('receipt_shape');
  const p = receipt.payload;
  if (receipt.algorithm !== 'Ed25519' || typeof receipt.signature !== 'string') return fail('signature_shape');
  if (!COMMIT.test(p.commitSha || '') || p.commitSha !== expectedCommit || !COMMIT.test(expectedCommit || '')) return fail('commit_mismatch');
  if (!HASH.test(p.envFingerprint || '') || !HASH.test(p.testSuiteHash || '')) return fail('hash_format');
  if (typeof p.runnerId !== 'string' || !p.runnerId.trim() || p.runnerId.length > 128) return fail('runner_id');
  if (typeof p.timestamp !== 'string') return fail('timestamp');
  const timestamp = Date.parse(p.timestamp);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== p.timestamp) return fail('timestamp');
  const age = now - timestamp;
  if (age < 0 || age >= DAY) return fail('receipt_expired_or_future');
  if (!Array.isArray(p.gates) || p.gates.length !== REQUIRED.length) return fail('missing_or_extra_gate');
  const names = p.gates.map(g => g && g.name);
  if (new Set(names).size !== names.length || REQUIRED.some(name => !names.includes(name))) return fail('missing_or_duplicate_gate');
  for (const gate of p.gates) {
    if (!gate || typeof gate !== 'object') return fail('gate_shape');
    let passes = false;
    if (gate.name === 'consensus') passes = Number.isFinite(gate.metric) && gate.metric >= 0.67;
    else if (gate.name === 'inferenceThroughput') passes = Number.isFinite(gate.metric) && gate.metric > 0;
    else if (gate.name === 'controlCharacters') passes = Number.isSafeInteger(gate.metric) && gate.metric === 0;
    else if (gate.name === 'tests') passes = !!gate.metric && Number.isSafeInteger(gate.metric.passed) && gate.metric.passed > 0 && Number.isSafeInteger(gate.metric.failed) && gate.metric.failed === 0;
    if (gate.status !== 'pass' || !passes) return fail('gate_failed:' + gate.name);
  }
  try {
    const signature = Buffer.from(receipt.signature, 'base64');
    if (signature.length !== 64 || !crypto.verify(null, Buffer.from(canonical(p)), publicKey, signature)) return fail('signature_invalid');
  } catch { return fail('signature_invalid'); }
  return { ok: true, commitSha: p.commitSha, ageMs: age };
}
function main(argv) {
  if (argv.length !== 4 || argv[2] !== '--commit' || !COMMIT.test(argv[3])) {
    process.stderr.write('Usage: node verify-receipt.cjs <receipt.json> <public-key.pem> --commit <40hex>\n');
    return 2;
  }
  try {
    const receipt = JSON.parse(fs.readFileSync(argv[0], 'utf8'));
    const publicKey = crypto.createPublicKey(fs.readFileSync(argv[1], 'utf8'));
    const result = verifyReceipt(receipt, publicKey, argv[3]);
    if (!result.ok) { process.stderr.write(result.reason + '\n'); return 1; }
    process.stdout.write(JSON.stringify(result) + '\n');
    return 0;
  } catch (error) { process.stderr.write(String(error.message || error) + '\n'); return 1; }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { canonical, verifyReceipt, main };
