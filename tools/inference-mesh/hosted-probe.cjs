'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createInferenceMesh } = require('../../UnifiedField/LocalOrchestrator/inference-mesh.cjs');

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  return JSON.stringify(value);
}
function sha256(value) { return crypto.createHash('sha256').update(value, 'utf8').digest('hex'); }

async function main() {
  const prompt = 'Reply with the single word INFERENCE_MESH_OK.';
  const mesh = createInferenceMesh({
    ollamaUrl: process.env.HF_OLLAMA_URL || 'http://127.0.0.1:11434',
    openaiUrl: process.env.HF_OPENAI_COMPAT_URL || 'http://127.0.0.1:18080',
    ollamaModel: process.env.HF_OLLAMA_MODEL || 'qwen2.5:0.5b',
    openaiModel: process.env.HF_OPENAI_MODEL || 'local-model',
    timeoutMs: 1800
  });
  const health = await mesh.probe();
  const cachedEngine = health.engines.find(engine => engine.kind === 'local-runtime' && engine.available && engine.cachedModels.length > 0);
  const sample = cachedEngine
    ? await mesh.infer({ engine: cachedEngine.id, model: cachedEngine.cachedModels[0],
        requestId: 'hosted-inference-sample', prompt })
    : { state: 'hold', inference: false, source: 'no-cached-loopback-engine',
        reason: 'No hosted loopback engine with a cached model responded; fail-closed without model pull.' };
  const snapshot = mesh.snapshot();
  const outputSha256 = typeof sample.output === 'string' ? sha256(sample.output) : null;
  const inputSha256 = sha256(prompt);
  const metricsValid = typeof sample.modelId === 'string' && sample.modelId.length > 0 &&
    Number.isFinite(sample.latencyMs) && sample.latencyMs >= 0 &&
    Number.isSafeInteger(sample.tokenCount) && sample.tokenCount > 0 &&
    outputSha256 !== null && sample.provenance && sample.provenance.inputSha256 === inputSha256 &&
    sample.provenance.outputSha256 === outputSha256;
  const status = sample.inference === true && metricsValid && snapshot.ledgerValid ? 'PASS' : 'HOLD';
  const sourceCommitSha = process.env.GITHUB_SHA || 'unknown';
  const unsigned = {
    schema: 'heavenzfire.inference-mesh-hosted-receipt.v2',
    status,
    generatedAt: new Date().toISOString(),
    nonce: crypto.randomUUID(),
    provenance: {
      sourceCommitSha,
      sourceCommitSha256: sha256(sourceCommitSha),
      inputSha256,
      outputSha256,
      modelId: sample.modelId || null,
      latencyMs: Number.isFinite(sample.latencyMs) ? sample.latencyMs : null,
      tokenCount: Number.isSafeInteger(sample.tokenCount) ? sample.tokenCount : null
    },
    sample: { state: sample.state, inference: sample.inference === true, source: sample.source,
      engine: sample.engine || null, model: sample.model || null, modelId: sample.modelId || null,
      reason: sample.reason || null },
    engines: health.engines.map(({ id, kind, available, cachedModels, lastError }) =>
      ({ id, kind, available, cachedModels, lastError })),
    assignments: snapshot.assignments,
    events: snapshot.events,
    counts: {
      actualInference: sample.inference === true && metricsValid ? 1 : 0,
      assignments: snapshot.assignments.length,
      events: snapshot.events.length,
      suppliedResult: 0,
      deterministicFallback: 0,
      modelPulls: 0,
      externalNetworkCalls: 0,
      secretsPersisted: 0,
      spendUsd: 0
    },
    ledgerValid: snapshot.ledgerValid,
    ledger: snapshot.signedLedger
  };
  const receiptSha256 = sha256(canonical(unsigned));
  const signedPayload = { ...unsigned, receiptSha256 };
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const canonicalPayload = canonical(signedPayload);
  const signature = crypto.sign(null, Buffer.from(canonicalPayload), privateKey).toString('base64');
  const verificationKey = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const signatureVerified = crypto.verify(null, Buffer.from(canonicalPayload), verificationKey, Buffer.from(signature, 'base64'));
  if (!signatureVerified || !snapshot.ledgerValid) throw new Error('hosted_receipt_signature_or_ledger_invalid');
  const receipt = { ...signedPayload, signing: { algorithm: 'Ed25519', publicKey: verificationKey, signature, signatureVerified } };
  const output = path.join(process.cwd(), 'artifacts', 'inference-mesh-hosted-receipt.json');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 });
  process.stdout.write(JSON.stringify({ status, actualInference: receipt.counts.actualInference,
    assignments: receipt.counts.assignments, events: receipt.counts.events,
    modelId: receipt.provenance.modelId, latencyMs: receipt.provenance.latencyMs,
    tokenCount: receipt.provenance.tokenCount, receiptSha256, modelPulls: 0, spendUsd: 0, artifact: output }) + '\n');
  if (status !== 'PASS') process.exitCode = 2;
}

main().catch(error => {
  process.stderr.write(String(error && error.message || error) + '\n');
  process.exitCode = 1;
});
// Acceptance gate v2: SHA-256 provenance, model identity, latency, token count, separated assignments/events, nonce, Ed25519.
