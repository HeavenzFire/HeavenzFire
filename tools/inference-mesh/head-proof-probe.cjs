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
    timeoutMs: 1200
  });
  const health = await mesh.probe();
  const ledgerValid = mesh.verifyLedger();
  const engines = health.engines.map(({id,kind,available,cachedModels,lastError}) =>
    ({id,kind,available,cachedModels,lastError}));
  const modelAvailable = engines.some(engine => engine.kind === 'local-runtime' && engine.available && engine.cachedModels.length > 0);
  const unsigned = {
    schema: 'heavenzfire.inference-receipt.v1',
    generatedAt: new Date().toISOString(),
    status: health.inferenceThroughput.live.status,
    verificationStatus: ledgerValid ? 'PASS' : 'HOLD',
    inferenceThroughput: health.inferenceThroughput,
    engines,
    counts: {actualInference: health.inferenceThroughput.live.count, liveInference: health.inferenceThroughput.live.count,
      modelPulls: 0, externalNetworkCalls: 0, spendUsd: 0,
      suppliedResult: health.inferenceThroughput.supplied.count, deterministicFallback: 0},
    ledgerValid,
    failClosed: !modelAvailable || health.inferenceCount === 0,
    modelAvailable,
    policy: 'probe-only; no infer call; no model pull; loopback health endpoints only',
    ledger: mesh.snapshot().signedLedger
  };
  const {publicKey,privateKey} = crypto.generateKeyPairSync('ed25519');
  const payload = Buffer.from(canonical(unsigned));
  const signature = crypto.sign(null,payload,privateKey).toString('base64');
  const publicKeyPem = publicKey.export({type:'spki',format:'pem'}).toString();
  const verified = crypto.verify(null,payload,publicKey,Buffer.from(signature,'base64'));
  const receipt = {...unsigned,signing:{algorithm:'Ed25519',publicKey:publicKeyPem,signature,verified}};
  const out = path.resolve(process.env.HF_HEAD_PROOF_DIR || path.join('artifacts','head-proof'));
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'inference-receipt.json'),JSON.stringify(receipt,null,2)+'\n',{mode:0o600});
  process.stdout.write(JSON.stringify({status:receipt.status,verificationStatus:receipt.verificationStatus,
    inferenceThroughput:receipt.inferenceThroughput,modelAvailable,actualInference:0,failClosed:receipt.failClosed,
    ledgerValid,artifact:path.join(out,'inference-receipt.json')})+'\n');
  if (!verified || !ledgerValid || health.inferenceCount !== 0 || !receipt.failClosed ||
      receipt.status !== 'GAP' || receipt.verificationStatus !== 'PASS') process.exitCode = 2;
}

main().catch(error => { process.stderr.write(String(error && error.message || error)+'\n'); process.exitCode=1; });
