'use strict';

const crypto = require('node:crypto');

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function verifySuppliedReceipt(receipt, publicKeyPem) {
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) throw new Error('inference_receipt_invalid');
  const { provider, model, output, outputHash, assignments, events, signature } = receipt;
  if (!['GPT', 'Gemini', 'Muse'].includes(provider)) throw new Error('inference_receipt_provider_denied');
  if (typeof model !== 'string' || !model.trim() || typeof output !== 'string') throw new Error('inference_receipt_payload_invalid');
  if (!Number.isSafeInteger(assignments) || assignments < 1 || !Number.isSafeInteger(events) || events < 1) throw new Error('inference_receipt_counts_invalid');
  const expectedHash = crypto.createHash('sha256').update(output, 'utf8').digest('hex');
  if (outputHash !== expectedHash) throw new Error('inference_receipt_hash_mismatch');
  if (typeof publicKeyPem !== 'string' || !publicKeyPem.includes('PUBLIC KEY')) throw new Error('inference_receipt_public_key_missing');
  if (typeof signature !== 'string') throw new Error('inference_receipt_signature_missing');
  const unsigned = { provider, model, output, outputHash, assignments, events };
  const ok = crypto.verify(null, Buffer.from(canonical(unsigned)), publicKeyPem, Buffer.from(signature, 'base64'));
  if (!ok) throw new Error('inference_receipt_signature_invalid');
  return Object.freeze({ provider, model, outputHash, assignments, events, verified: true, inferenceCounted: true });
}

module.exports = { canonical, verifySuppliedReceipt };
