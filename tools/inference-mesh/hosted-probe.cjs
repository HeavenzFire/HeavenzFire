'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  validateSuppliedResults,
  verifyManifestSignature,
  canonical
} = require('./supplied-result-consumer.cjs');

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function verifyLedger(entries) {
  let previousHash = '0'.repeat(64);
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    if (!entry || entry.sequence !== index + 1 || entry.previousHash !== previousHash ||
        typeof entry.hash !== 'string' || typeof entry.signature !== 'string') return false;
    const body = { sequence: entry.sequence, previousHash: entry.previousHash, event: entry.event };
    const raw = Buffer.from(canonical(body));
    if (sha256(raw) !== entry.hash) return false;
    try {
      if (!crypto.verify(null, raw, entry.publicKey, Buffer.from(entry.signature, 'base64'))) return false;
    } catch { return false; }
    previousHash = entry.hash;
  }
  return true;
}

function main() {
  const manifestPath = path.resolve(process.env.HF_SUPPLIED_RESULTS_PATH ||
    path.join(process.cwd(), 'artifacts', 'supplied-inference', 'supplied-results.json'));
  const manifestBytes = fs.readFileSync(manifestPath);
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  const sampledDotIds = Array.from({ length: 100 }, (_, index) =>
    'hosted-inference-dot-' + String(index + 1).padStart(3, '0'));
  const validation = validateSuppliedResults(manifest, sampledDotIds);
  const manifestSignatureVerified = verifyManifestSignature(manifest);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  let previousHash = '0'.repeat(64);
  const ledger = validation.events.map((event, index) => {
    const body = { sequence: index + 1, previousHash, event };
    const raw = Buffer.from(canonical(body));
    const hash = sha256(raw);
    const signature = crypto.sign(null, raw, privateKey).toString('base64');
    const entry = {
      ...body, hash, signature,
      publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString()
    };
    previousHash = hash;
    return entry;
  });
  const ledgerValid = validation.accepted && manifestSignatureVerified && verifyLedger(ledger);
  const counts = {
    actualInference: 0,
    suppliedResult: validation.modelInferenceEvents,
    inferenceEvents: validation.events.length,
    dotAssignments: validation.assignments.length,
    assignments: validation.assignments.length,
    events: validation.events.length,
    uniqueSampledDots: sampledDotIds.length,
    modelPulls: 0,
    externalNetworkCalls: 0,
    secretsPersisted: 0,
    spendUsd: 0,
    deterministicFallback: 0
  };
  const accountingPass = counts.actualInference === 0 && counts.suppliedResult === 2 &&
    counts.inferenceEvents === 2 && counts.dotAssignments === 200 &&
    counts.assignments === 200 && counts.events === 2 && counts.uniqueSampledDots === 100;
  const liveInferenceGap = counts.actualInference === 0;
  const status = ledgerValid && accountingPass && !liveInferenceGap ? 'PASS' : 'HOLD';
  const sourceCommitSha = process.env.GITHUB_SHA || 'unknown';
  const unsigned = {
    schema: 'heavenzfire.inference-receipt.v1',
    mode: 'supplied-result-only',
    status,
    inferenceThroughput: {
      live: { events: 0, eventsPerSecond: null, status: 'GAP', evidence: null },
      supplied: { events: counts.suppliedResult, assignments: counts.dotAssignments, status: 'SUPPLIED_ONLY' },
      policy: 'Supplied provider results are not live inference and never contribute to live throughput.'
    },
    generatedAt: new Date().toISOString(),
    sourceCommitSha,
    sourceCommitSha256: sha256(Buffer.from(sourceCommitSha)),
    manifestSha256: sha256(manifestBytes),
    manifestSignatureVerified,
    providerIdentityAttested: false,
    attestationNote: 'The supplied manifest signature verifies its contents; the embedded key does not independently attest provider identity.',
    engines: validation.accepted ? manifest.results.map(result => ({
      id: result.provider,
      kind: 'supplied-result',
      model: result.model,
      outputSha256: result.outputSha256,
      available: true,
      assignments: 100,
      events: 1
    })) : [],
    counts,
    sampledDotIds,
    assignments: validation.assignments,
    events: validation.events,
    ledger,
    ledgerValid,
    failClosed: true,
    modelAvailable: false,
    modelPulls: 0,
    externalNetworkCalls: 0,
    spendUsd: 0,
    rejectionReason: validation.reason,
    provenancePolicy: manifest.provenancePolicy || null
  };
  const receiptSha256 = sha256(Buffer.from(canonical(unsigned)));
  const signedPayload = { ...unsigned, receiptSha256 };
  const receiptSignature = crypto.sign(null, Buffer.from(canonical(signedPayload)), privateKey).toString('base64');
  const verificationKey = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const signatureVerified = crypto.verify(null, Buffer.from(canonical(signedPayload)),
    verificationKey, Buffer.from(receiptSignature, 'base64'));
  const receipt = {
    ...signedPayload,
    signing: { algorithm: 'Ed25519', publicKey: verificationKey,
      signature: receiptSignature, signatureVerified }
  };
  const output = path.join(process.cwd(), 'artifacts', 'inference-mesh-hosted-receipt.json');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 });
  process.stdout.write(JSON.stringify({
    status, actualInference: counts.actualInference,
    inferenceThroughput: unsigned.inferenceThroughput, assignments: counts.assignments,
    events: counts.events, uniqueSampledDots: counts.uniqueSampledDots,
    manifestSignatureVerified, providerIdentityAttested: false,
    receiptSha256, modelPulls: 0, spendUsd: 0, artifact: output
  }) + '\n');
  if (!ledgerValid || !accountingPass || !signatureVerified) process.exitCode = 2;
}

try { main(); }
catch (error) {
  process.stderr.write(String(error && error.stack || error) + '\n');
  process.exitCode = 1;
}
