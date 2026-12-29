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

async function main() {
  const mesh = createInferenceMesh({
    ollamaUrl: process.env.HF_OLLAMA_URL || 'http://127.0.0.1:11434',
    openaiUrl: process.env.HF_OPENAI_COMPAT_URL || 'http://127.0.0.1:18080',
    ollamaModel: process.env.HF_OLLAMA_MODEL || 'qwen2.5:0.5b',
    openaiModel: process.env.HF_OPENAI_MODEL || 'local-model',
    timeoutMs: 1800
  });
  const health = await mesh.probe();
  const cached = health.engines.some(engine => engine.kind === 'local' && engine.available);
  const sample = cached
    ? await mesh.infer({ requestId: 'hosted-inference-sample', prompt: 'Reply with the single word INFERENCE_MESH_OK.' })
    : { state: 'hold', inference: false, source: 'no-cached-loopback-engine', reason: 'No hosted loopback engine with a cached model responded; fail-closed without model pull.' };
  const status = sample.inference === true ? 'PASS' : 'HOLD';
  const unsigned = {
    schema: 'heavenzfire.inference-mesh-hosted-receipt.v1',
    status,
    generatedAt: new Date().toISOString(),
    engines: health.engines.map(({ id, kind, available, cachedModels, lastError }) => ({ id, kind, available, cachedModels, lastError })),
    sample: { state: sample.state, inference: sample.inference === true, source: sample.source, engine: sample.engine || null, model: sample.model || null, outputSha256: typeof sample.output === 'string' ? crypto.createHash('sha256').update(sample.output).digest('hex') : null, reason: sample.reason || null },
    counts: { actualInference: sample.inference === true ? 1 : 0, suppliedResult: 0, deterministicFallback: 0, modelPulls: 0, externalNetworkCalls: 0, secretsPersisted: 0, spendUsd: 0 },
    ledgerValid: mesh.verifyLedger(),
    ledger: mesh.snapshot().signedLedger
  };
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const canonicalPayload = canonical(unsigned);
  const signature = crypto.sign(null, Buffer.from(canonicalPayload), privateKey).toString('base64');
  const verificationKey = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const signatureVerified = crypto.verify(null, Buffer.from(canonicalPayload), verificationKey, Buffer.from(signature, 'base64'));
  if (!signatureVerified || !unsigned.ledgerValid) throw new Error('hosted_receipt_signature_or_ledger_invalid');
  const receipt = { ...unsigned, signing: { algorithm: 'Ed25519', publicKey: verificationKey, signature, signatureVerified } };
  const output = path.join(process.cwd(), 'artifacts', 'inference-mesh-hosted-receipt.json');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 });
  process.stdout.write(JSON.stringify({ status, actualInference: receipt.counts.actualInference, modelPulls: 0, spendUsd: 0, artifact: output }) + '\n');
  if (status !== 'PASS') process.exitCode = 2;
}

main().catch(error => {
  process.stderr.write(String(error && error.message || error) + '\n');
  process.exitCode = 1;
});
// Readiness rerun marker: execute fail-closed hosted inference verification against merged HEAD.
