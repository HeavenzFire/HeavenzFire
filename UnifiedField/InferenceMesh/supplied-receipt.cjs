'use strict';

const crypto = require('node:crypto');
const { consumeNonce } = require('./nonce-store.cjs');

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function verifySuppliedReceipt(receipt, publicKeyPem, options = {}) {
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) throw new Error('inference_receipt_invalid');
  const { provider, model, modelId, output, inputSha256, outputSha256, provenanceSha256,
    latencyMs, tokenCount, assignments, events, nonce, signature } = receipt;
  if (!['GPT', 'Gemini', 'Muse'].includes(provider)) throw new Error('inference_receipt_provider_denied');
  if (typeof model !== 'string' || !model.trim() || typeof modelId !== 'string' || !modelId.trim() ||
      typeof output !== 'string' || !output.trim()) throw new Error('inference_receipt_payload_invalid');
  if (!/^[a-f0-9]{64}$/.test(inputSha256 || '') || !/^[a-f0-9]{64}$/.test(outputSha256 || '')) {
    throw new Error('inference_receipt_provenance_hash_invalid');
  }
  if (sha256(output) !== outputSha256) throw new Error('inference_receipt_hash_mismatch');
  if (!Number.isFinite(latencyMs) || latencyMs < 0 || latencyMs > 86400000 ||
      !Number.isSafeInteger(tokenCount) || tokenCount < 1) throw new Error('inference_receipt_metrics_invalid');
  if (assignments !== 200 || events !== 2) throw new Error('inference_receipt_counts_invalid');
  if (typeof nonce !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(nonce)) throw new Error('inference_receipt_nonce_invalid');
  const provenance = { inputSha256, outputSha256, modelId, latencyMs, tokenCount };
  if (sha256(canonical(provenance)) !== provenanceSha256) throw new Error('inference_receipt_provenance_mismatch');
  if (typeof publicKeyPem !== 'string' || !publicKeyPem.includes('PUBLIC KEY')) throw new Error('inference_receipt_public_key_missing');
  if (typeof signature !== 'string') throw new Error('inference_receipt_signature_missing');
  const unsigned = { provider, model, modelId, output, inputSha256, outputSha256, provenanceSha256,
    latencyMs, tokenCount, assignments, events, nonce };
  let ok = false;
  try { ok = crypto.verify(null, Buffer.from(canonical(unsigned)), publicKeyPem, Buffer.from(signature, 'base64')); }
  catch { ok = false; }
  if (!ok) throw new Error('inference_receipt_signature_invalid');

  consumeNonce(nonce, { storePath: options.nonceStorePath || options.storePath });
  return Object.freeze({ ...unsigned, verified: true, inferenceCounted: true });
}

module.exports = { canonical, sha256, verifySuppliedReceipt };
