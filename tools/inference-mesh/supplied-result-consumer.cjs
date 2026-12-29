'use strict';

const crypto = require('node:crypto');

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  return JSON.stringify(value);
}
function sha256(value) { return crypto.createHash('sha256').update(value, 'utf8').digest('hex'); }
function verifyManifestSignature(manifest) {
  if (!manifest || !manifest.signing || manifest.signing.algorithm !== 'Ed25519') return false;
  const { signing, ...body } = manifest;
  try {
    return crypto.verify(null, Buffer.from(canonical(body)), signing.publicKey,
      Buffer.from(signing.signature, 'base64'));
  } catch { return false; }
}
function validateSuppliedResults(manifest, sampledDotIds) {
  const fail = reason => ({ accepted: false, reason, modelInferenceEvents: 0, assignments: [], events: [] });
  if (!manifest || manifest.schema !== 'heavenzfire.supplied-inference.v1') return fail('manifest_schema_invalid');
  if (manifest.status !== 'READY' || !Array.isArray(manifest.results) || manifest.results.length !== 2)
    return fail('exactly_two_real_supplied_results_required');
  if (!Array.isArray(sampledDotIds) || sampledDotIds.length !== 100 ||
      new Set(sampledDotIds).size !== 100 || sampledDotIds.some(id => typeof id !== 'string' || !id))
    return fail('exactly_100_unique_sampled_dot_ids_required');
  if (!verifyManifestSignature(manifest)) return fail('manifest_signature_invalid');
  const providers = new Set();
  for (const result of manifest.results) {
    if (!result || !['gemini', 'gpt'].includes(result.provider) ||
        typeof result.turnRef !== 'string' || !result.turnRef ||
        typeof result.model !== 'string' || !result.model ||
        typeof result.output !== 'string' || !result.output.trim() ||
        result.sourceType !== 'supplied-model-turn' ||
        !/^[0-9a-f]{64}$/.test(result.outputSha256 || '') ||
        sha256(result.output) !== result.outputSha256) return fail('supplied_result_or_provenance_invalid');
    if (providers.has(result.provider)) return fail('duplicate_provider_result');
    providers.add(result.provider);
  }
  if (!providers.has('gemini') || !providers.has('gpt')) return fail('gemini_and_gpt_results_required');
  const assignments = [];
  const events = [];
  for (const result of manifest.results) {
    events.push({
      type: 'supplied-inference-accepted',
      provider: result.provider,
      model: result.model,
      turnRef: result.turnRef,
      outputSha256: result.outputSha256,
      assignedDotCount: 100
    });
    for (const dotId of sampledDotIds) assignments.push({
      dotId, provider: result.provider, turnRef: result.turnRef,
      outputSha256: result.outputSha256, inferenceEventRef: result.provider
    });
  }
  return {
    accepted: true,
    reason: null,
    modelInferenceEvents: 2,
    assignments,
    events,
    accounting: { suppliedModelInferences: 2, inferenceEvents: 2, dotAssignments: 200, uniqueSampledDots: 100 }
  };
}
function createSignedManifest(unsigned, keyPair) {
  const keys = keyPair || crypto.generateKeyPairSync('ed25519');
  const signature = crypto.sign(null, Buffer.from(canonical(unsigned)), keys.privateKey).toString('base64');
  return {
    manifest: { ...unsigned, signing: {
      algorithm: 'Ed25519',
      publicKey: keys.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
      signature
    }},
    keyPair: keys
  };
}
module.exports = { canonical, sha256, verifyManifestSignature, validateSuppliedResults, createSignedManifest };
