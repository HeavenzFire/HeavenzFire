'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const COMMIT = /^[a-f0-9]{40}$/;
const HASH = /^[a-f0-9]{64}$/;
const REQUIRED = ['consensus', 'inferenceThroughput', 'swarmLifecycle', 'controlCharacters', 'tests'];
const DAY = 24 * 60 * 60 * 1000;
const { verifyInferenceEvidence } = require('./inference-evidence.cjs');
const { verifySwarmLifecycleEvidence } = require('./swarm-lifecycle-evidence.cjs');
const { verifyEvidenceDocument } = require('./verify-zdh-external-evidence.cjs');
function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new TypeError('non-JSON value');
    return encoded;
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
function sha256(value) { return crypto.createHash('sha256').update(canonical(value), 'utf8').digest('hex'); }
function verifyReceipt(receipt, publicKey, expectedCommit, now = Date.now()) {
  const fail = reason => ({ ok: false, reason });
  if (!receipt || typeof receipt !== 'object' || !receipt.payload) return fail('receipt_shape');
  const p = receipt.payload, e = p.envelope;
  if (receipt.algorithm !== 'Ed25519' || typeof receipt.signature !== 'string') return fail('signature_shape');
  if (!e || typeof e !== 'object' || !COMMIT.test(e.commitSha || '') || e.commitSha !== expectedCommit || !COMMIT.test(expectedCommit || '')) return fail('commit_mismatch');
  if (!p.environment || typeof p.environment !== 'object' || !Array.isArray(p.testGroups)) return fail('evidence_missing');
  if (!HASH.test(e.envFingerprint || '') || sha256(p.environment) !== e.envFingerprint) return fail('environment_fingerprint_mismatch');
  if (!HASH.test(e.testSuiteHash || '') || sha256(p.testGroups) !== e.testSuiteHash) return fail('test_suite_hash_mismatch');
  if (typeof e.runnerId !== 'string' || !e.runnerId.trim() || e.runnerId.length > 128) return fail('runner_id');
  if (typeof e.timestamp !== 'string') return fail('timestamp');
  const timestamp = Date.parse(e.timestamp);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== e.timestamp) return fail('timestamp');
  const age = now - timestamp;
  if (age < 0 || age >= DAY) return fail('receipt_expired_or_future');
  if (!Array.isArray(e.gates) || e.gates.length !== REQUIRED.length) return fail('missing_or_extra_gate');
  const names = e.gates.map(g => g && g.name);
  if (new Set(names).size !== names.length || REQUIRED.some(name => !names.includes(name))) return fail('missing_or_duplicate_gate');
  try {
    const signature = Buffer.from(receipt.signature, 'base64');
    if (signature.length !== 64 || !crypto.verify(null, Buffer.from(canonical(p)), publicKey, signature)) return fail('signature_invalid');
  } catch { return fail('signature_invalid'); }
  if (p.schema === 'heavenzfire.local-green-receipt.v1') {
    if (p.commit !== e.commitSha || !COMMIT.test(p.tree || '')) return fail('commit_tree_binding_mismatch');
    if (!p.zdhExternalEvidence || typeof p.zdhExternalEvidence !== 'object') return fail('zdh_external_evidence_missing');
    let zdhDocument;
    try { zdhDocument = JSON.parse(fs.readFileSync(require('node:path').join(__dirname, '../../production-freeze/evidence/zdh-llama-server-evidence.v1.json'), 'utf8')); }
    catch { return fail('zdh_external_evidence_source_missing'); }
    let zdhExpected;
    try {
      if (typeof p.zdhExternalEvidence.resolvedSourceCommit !== 'string') return fail('zdh_external_evidence_invalid');
      zdhExpected = verifyEvidenceDocument(zdhDocument, { expectedCommit: p.commit, resolveCommit: prefix => p.zdhExternalEvidence.resolvedSourceCommit });
    } catch { return fail('zdh_external_evidence_invalid'); }
    if (canonical(p.zdhExternalEvidence) !== canonical(zdhExpected)) return fail('zdh_external_evidence_invalid');
    const evidence = verifyInferenceEvidence(p.inferenceEvidence, p.commit, p.tree);
    if (!evidence.valid) return fail('inference_evidence_invalid');
    const gate = e.gates.find(item => item && item.name === 'inferenceThroughput');
    if (!gate || (p.inferenceEvidence.status === 'PASS' && (gate.status !== 'pass' || gate.metric !== p.inferenceEvidence.metric)) ||
        (p.inferenceEvidence.status === 'BLOCKED' && (gate.status !== 'gap' || gate.metric !== null))) return fail('inference_evidence_gate_mismatch');
  }
  if (p.schema === 'heavenzfire.local-green-receipt.v1') {
    const swarm = verifySwarmLifecycleEvidence(p.swarmLifecycleEvidence, p.commit);
    if (!swarm.valid) return fail('swarm_lifecycle_evidence_invalid');
    const gate = e.gates.find(item => item && item.name === 'swarmLifecycle');
    if (!gate || (swarm.status === 'PASS' && (gate.status !== 'pass' || canonical(gate.metric) !== canonical(swarm.metric))) ||
        (swarm.status === 'GAP' && (gate.status !== 'gap' || gate.metric !== null))) return fail('swarm_lifecycle_evidence_gate_mismatch');
  }
  const gapGates = [];
  for (const gate of e.gates) {
    if (!gate || typeof gate !== 'object') return fail('gate_shape');
    if (['inferenceThroughput', 'swarmLifecycle'].includes(gate.name) && gate.status === 'gap' && gate.metric === null) { gapGates.push(gate.name); continue; }
    let passes = false;
    if (gate.name === 'consensus') passes = Number.isFinite(gate.metric) && gate.metric >= 0.67;
    else if (gate.name === 'inferenceThroughput') passes = Number.isFinite(gate.metric) && gate.metric > 0;
    else if (gate.name === 'swarmLifecycle') passes = !!gate.metric && ((gate.metric.completedAgents === 10000 && gate.metric.uniqueAgents === 10000 && gate.metric.waves === 6 && gate.metric.shards === 120 && gate.metric.launchCompleted === 10000 && gate.metric.launchUniqueReceipts === 10000 && gate.metric.launchVerifiedReceipts === 10000 && HASH.test(gate.metric.launchReceiptSha256 || '') && HASH.test(gate.metric.cascadeProofSha256 || '')) || (gate.metric.proofType === 'exact-entrypoint-kill-restart' && gate.metric.testedCommit === e.commitSha && gate.metric.workers === 128 && gate.metric.dots === 10000 && gate.metric.completed === 10000 && gate.metric.uniqueReceipts === 10000 && gate.metric.verifiedReceipts === 10000 && gate.metric.receiptCount === 10000 && gate.metric.exactlyOnce === true && gate.metric.killCount > 0 && gate.metric.recoveries > 0 && HASH.test(gate.metric.launchReceiptSha256 || '')));
    else if (gate.name === 'controlCharacters') passes = Number.isSafeInteger(gate.metric) && gate.metric === 0;
    else if (gate.name === 'tests') passes = !!gate.metric && Number.isSafeInteger(gate.metric.passed) && gate.metric.passed > 0 && Number.isSafeInteger(gate.metric.failed) && gate.metric.failed === 0;
    if (gate.status !== 'pass' || !passes) return fail('gate_failed:' + gate.name);
  }
  return { ok: true, readiness: gapGates.length ? 'HOLD' : 'PASS', offlineEligible: gapGates.length === 0,
    gapGates, reason: gapGates.length ? 'gate_gap:' + gapGates.join(',') : null, commitSha: e.commitSha, ageMs: age };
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
module.exports = { canonical, sha256, verifyReceipt, main };
