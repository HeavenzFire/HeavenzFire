'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const COMMIT = /^[a-f0-9]{40}$/;
const HASH = /^[a-f0-9]{64}$/;
const REQUIRED = ['consensus', 'inferenceThroughput', 'swarmLifecycle', 'controlCharacters', 'tests', 'macos'];
const DAY = 24 * 60 * 60 * 1000;
const { verifyInferenceEvidence } = require('./inference-evidence.cjs');
const { verifySwarmLifecycleEvidence } = require('./swarm-lifecycle-evidence.cjs');
const { verifyBoundZdhEvidence } = require('./bound-evidence.cjs');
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
function isProductionEligible(gapGates, zdhVerified, lifecycleVerified) {
  return Array.isArray(gapGates) && gapGates.length === 0 && zdhVerified === true && lifecycleVerified === true;
}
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
  let zdhVerification = null;
  if (p.schema === 'heavenzfire.local-green-receipt.v1') {
    if (!COMMIT.test(p.testedHead || '')) return fail('tested_head_invalid');
    if (p.commit !== e.commitSha || !COMMIT.test(p.tree || '')) return fail('commit_tree_binding_mismatch');
    const evidence = verifyInferenceEvidence(p.inferenceEvidence, p.commit, p.tree);
    if (!evidence.valid) return fail('inference_evidence_invalid');
    const gate = e.gates.find(item => item && item.name === 'inferenceThroughput');
    if (p.zdhEvidence) {
      const zdh = verifyBoundZdhEvidence(p.zdhEvidence, p.bindingCommit, p.sourceHead, p.testedHead);
      zdhVerification = zdh;
      const expectedHostedStatus = p.inferenceEvidence.reason === 'LIVE_INFERENCE_PROBE_GAP' ? 'GAP' : (p.inferenceEvidence.status === 'PASS' ? 'PASS' : 'GAP');
      const expectedZdhStatus = zdh.valid ? 'PASS' : 'HOLD';
      if (!zdh.valid || p.hostedInferenceStatus !== expectedHostedStatus || p.zdhEvidenceStatus !== expectedZdhStatus ||
          !gate || gate.status !== 'pass' || gate.metric !== zdh.metric) return fail('zdh_or_hosted_inference_evidence_mismatch');
    } else {
      const expectedHostedStatus = p.inferenceEvidence.reason === 'LIVE_INFERENCE_PROBE_GAP' ? 'GAP' : (p.inferenceEvidence.status === 'PASS' ? 'PASS' : 'GAP');
      if (p.hostedInferenceStatus !== expectedHostedStatus || p.zdhEvidenceStatus !== 'HOLD' || !gate ||
          (p.inferenceEvidence.status === 'PASS' && (gate.status !== 'pass' || gate.metric !== p.inferenceEvidence.metric)) ||
          (p.inferenceEvidence.status === 'BLOCKED' && (gate.status !== 'gap' || gate.metric !== null))) return fail('inference_evidence_gate_mismatch');
    }
  }
  if (p.schema === 'heavenzfire.local-green-receipt.v1') {
    const lifecycleSourceHead = p.sourceHead || p.testedHead || p.commit;
    const lifecycleTestedCommit = p.testedHead || p.commit;
    if (!COMMIT.test(lifecycleSourceHead || '') || !COMMIT.test(lifecycleTestedCommit || '')) return fail('swarm_lifecycle_tested_head_invalid');
    const swarm = verifySwarmLifecycleEvidence(p.swarmLifecycleEvidence, lifecycleSourceHead, lifecycleTestedCommit);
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
    else if (gate.name === 'macos') passes = !!p.macosEvidence && p.macosEvidence.status === 'PASS' && p.macosEvidence.headSha === p.testedHead && Number.isSafeInteger(p.macosEvidence.runId) && p.macosEvidence.runId > 0 && p.macosEvidence.node22 === 'PASS' && p.macosEvidence.node24 === 'PASS' && canonical(gate.metric) === canonical(p.macosEvidence);
    else if (gate.name === 'inferenceThroughput') passes = Number.isFinite(gate.metric) && gate.metric > 0;
    else if (gate.name === 'swarmLifecycle') passes = !!gate.metric && gate.metric.launchDots === 10000 && gate.metric.launchCompleted === 10000 && gate.metric.launchUniqueReceipts === 10000 && gate.metric.launchVerifiedReceipts === 10000 && Number.isSafeInteger(gate.metric.launchWorkers) && gate.metric.launchWorkers >= 128 && Number.isSafeInteger(gate.metric.killCount) && gate.metric.killCount > 0 && Number.isSafeInteger(gate.metric.recoveries) && gate.metric.recoveries > 0 && (gate.metric.source === 'exact-entrypoint-kill-restart' ? gate.metric.completedDots === 10000 && gate.metric.uniqueDots === 10000 && /^[a-f0-9]{64}$/.test(gate.metric.launchReceiptSha256 || '') && /^[a-f0-9]{64}$/.test(gate.metric.restartProofSha256 || '') : gate.metric.completedAgents === 10000 && gate.metric.uniqueAgents === 10000 && gate.metric.waves === 6 && gate.metric.shards === 120 && /^[a-f0-9]{64}$/.test(gate.metric.launchReceiptSha256 || '') && /^[a-f0-9]{64}$/.test(gate.metric.cascadeProofSha256 || ''));
    else if (gate.name === 'controlCharacters') passes = Number.isSafeInteger(gate.metric) && gate.metric === 0;
    else if (gate.name === 'tests') passes = !!gate.metric && Number.isSafeInteger(gate.metric.passed) && gate.metric.passed > 0 && Number.isSafeInteger(gate.metric.failed) && gate.metric.failed === 0;
    if (gate.status !== 'pass' || !passes) return fail('gate_failed:' + gate.name);
  }
  const zdhVerified = p.schema === 'heavenzfire.local-green-receipt.v1' && !!zdhVerification && zdhVerification.valid === true;
  const lifecycleVerified = p.schema === 'heavenzfire.local-green-receipt.v1' &&
    verifySwarmLifecycleEvidence(p.swarmLifecycleEvidence, p.sourceHead || p.testedHead || p.commit, p.testedHead || p.commit).status === 'PASS';
  // Hosted inference availability is reported independently. A signed, exact-bound ZDH
  // measurement satisfies the inferenceThroughput gate even when the hosted probe is GAP.
  const localEligible = isProductionEligible(gapGates, zdhVerified, lifecycleVerified) && e.gates.every(g => g && g.status === 'pass');
  const hostedEligible = p.hostedInferenceStatus === 'PASS';
  const productionEligible = localEligible;
  if (e.testedHead !== p.testedHead || canonical(e.macosEvidence) !== canonical(p.macosEvidence) || e.localEligible !== localEligible || e.hostedEligible !== hostedEligible || e.productionEligible !== productionEligible) return fail('eligibility_envelope_claim_mismatch');
  return { ok: true, readiness: productionEligible ? 'PASS' : 'HOLD', offlineEligible: gapGates.length === 0,
    localEligible, hostedEligible, productionEligible, hostedInferenceExcluded: productionEligible && !hostedEligible && p.hostedInferenceStatus === 'GAP', hostedInferenceStatus: p.hostedInferenceStatus || (p.inferenceEvidence && p.inferenceEvidence.status === 'BLOCKED' ? 'GAP' : 'PASS'),
    zdhEvidenceVerified: zdhVerified, lifecycleEvidenceVerified: lifecycleVerified,
    gapGates, reason: productionEligible ? null : (gapGates.length ? 'gate_gap:' + gapGates.join(',') : 'production_evidence_incomplete'), commitSha: e.commitSha, ageMs: age };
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
module.exports = { canonical, sha256, isProductionEligible, verifyReceipt, main };
