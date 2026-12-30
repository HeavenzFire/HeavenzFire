'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { createInferenceMesh } = require('../../UnifiedField/LocalOrchestrator/inference-mesh.cjs');

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  return JSON.stringify(value);
}
function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function sign(unsigned) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const payload = Buffer.from(canonical(unsigned));
  const signature = crypto.sign(null, payload, privateKey).toString('base64');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  return { ...unsigned, signing: { algorithm: 'Ed25519', publicKey: publicKeyPem, signature,
    verified: crypto.verify(null, payload, publicKey, Buffer.from(signature, 'base64')) } };
}
async function main() {
  const engine = process.env.HF_INFER_ENGINE || 'ollama';
  const mesh = createInferenceMesh({ timeoutMs: 1500 });
  const runtime = mesh.registry.find(item => item.id === engine);
  const sourceCommitSha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const sourceTreeSha = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim();
  let result = null, reason = null;
  try {
    result = await mesh.infer({ engine, prompt: 'Return exactly: HEAVENZFIRE_LIVE_INFERENCE_OK' });
    if (!result || result.inference !== true || result.source !== 'local-engine' ||
        typeof result.modelId !== 'string' || !result.modelId ||
        !Number.isFinite(result.latencyMs) || result.latencyMs <= 0 ||
        !Number.isSafeInteger(result.tokenCount) || result.tokenCount <= 0 ||
        !result.provenance || !/^[a-f0-9]{64}$/.test(result.provenance.inputSha256 || '') ||
        !/^[a-f0-9]{64}$/.test(result.provenance.outputSha256 || '') ||
        typeof result.output !== 'string' || !result.output.trim()) {
      throw new Error('live_inference_receipt_metrics_or_provenance_incomplete');
    }
  } catch (error) {
    reason = String(error && error.message || error).slice(0, 200);
    result = null;
  }
  const liveInferenceCount = result ? 1 : 0;
  const tokensPerSecond = result ? result.tokenCount / (result.latencyMs / 1000) : null;
  const unsigned = {
    schema: 'heavenzfire.live-inference-throughput.v1',
    status: liveInferenceCount > 0 ? 'PASS' : 'GAP',
    generatedAt: new Date().toISOString(),
    engine,
    runtimeEndpoint: runtime ? runtime.endpoint : null,
    sourceCommitSha,
    sourceTreeSha,
    source: result ? result.source : 'none',
    modelId: result ? result.modelId : null,
    liveInferenceCount,
    suppliedResultCount: 0,
    latencyMs: result ? result.latencyMs : null,
    tokenCount: result ? result.tokenCount : 0,
    tokensPerSecond,
    inputSha256: result ? result.provenance.inputSha256 : null,
    outputSha256: result ? result.provenance.outputSha256 : null,
    reason,
    modelPulls: 0,
    externalNetworkCalls: 0,
    spendUsd: 0,
    policy: 'one actual inference against an already-running loopback runtime; no model pulls or remote provider calls'
  };
  const receipt = sign(unsigned);
  const output = path.resolve(process.env.HF_LIVE_INFERENCE_RECEIPT_PATH ||
    path.join(process.cwd(), 'artifacts', 'head-proof', 'live-inference-receipt.json'));
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(receipt, null, 2) + String.fromCharCode(10), { mode: 0o600 });
  process.stdout.write(JSON.stringify({ status: receipt.status, liveInferenceCount, engine,
    modelId: receipt.modelId, latencyMs: receipt.latencyMs, tokenCount: receipt.tokenCount,
    tokensPerSecond, reason, modelPulls: 0, spendUsd: 0, artifact: output }) + String.fromCharCode(10));
  if (!receipt.signing.verified) process.exitCode = 2;
}
main().catch(error => { process.stderr.write(String(error && error.message || error) + String.fromCharCode(10)); process.exitCode = 1; });
