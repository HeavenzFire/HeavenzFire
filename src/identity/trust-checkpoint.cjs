'use strict';

const crypto = require('node:crypto');
const { canonicalize } = require('./index.cjs');
const { verifySignedTrustBundle } = require('./trust-bundle.cjs');

function bundleDigest(bundle) {
  return crypto.createHash('sha256')
    .update(Buffer.from(canonicalize({ statement: bundle.statement, signature: bundle.signature })))
    .digest('hex');
}

/**
 * Advance a signed trust-bundle checkpoint using a deployment-owned,
 * durable compare-and-set store. The store must protect both generation and
 * digest against rollback and must provide linearizable CAS semantics.
 *
 * Store contract:
 *   read() -> { generation: non-negative safe integer,
 *               bundleSha256: 64-char hex or null, revision: opaque string }
 *   compareAndSet({ expectedRevision, generation, bundleSha256 }) -> boolean
 *
 * This module deliberately does not pretend a local file or repository
 * variable is a protected checkpoint. Use an independently administered
 * transactional database, monotonic hardware-backed counter, or equivalent.
 */
async function verifyAndAdvanceTrustCheckpoint(bundle, rootPublicKey, store, options = {}) {
  if (!store || typeof store.read !== 'function' ||
      typeof store.compareAndSet !== 'function') {
    return { ok: false, reason: 'trust_checkpoint_store_unavailable' };
  }
  const maxAttempts = options.maxAttempts === undefined ? 8 : options.maxAttempts;
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 32) {
    return { ok: false, reason: 'trust_checkpoint_retry_limit_invalid' };
  }

  let digest;
  try {
    digest = bundleDigest(bundle);
  } catch {
    return { ok: false, reason: 'trust_bundle_digest_invalid' };
  }

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let checkpoint;
    try {
      checkpoint = await store.read();
    } catch {
      return { ok: false, reason: 'trust_checkpoint_read_failed' };
    }
    if (!checkpoint ||
        !Number.isSafeInteger(checkpoint.generation) ||
        checkpoint.generation < 0 ||
        !(checkpoint.bundleSha256 === null ||
          (typeof checkpoint.bundleSha256 === 'string' && /^[a-f0-9]{64}$/.test(checkpoint.bundleSha256))) ||
        (checkpoint.generation === 0 && checkpoint.bundleSha256 !== null) ||
        (checkpoint.generation > 0 && checkpoint.bundleSha256 === null) ||
        (typeof checkpoint.revision !== 'string' && !Number.isSafeInteger(checkpoint.revision))) {
      return { ok: false, reason: 'trust_checkpoint_record_invalid' };
    }

    const verified = verifySignedTrustBundle(bundle, rootPublicKey, {
      ...options,
      minGeneration: checkpoint.generation
    });
    if (!verified.ok) return verified;

    if (verified.generation === checkpoint.generation) {
      if (checkpoint.bundleSha256 !== digest) {
        return { ok: false, reason: 'trust_bundle_generation_equivocation' };
      }
      return { ...verified, checkpointAdvanced: false, checkpointRevision: checkpoint.revision };
    }

    let advanced;
    try {
      advanced = await store.compareAndSet({
        expectedRevision: checkpoint.revision,
        generation: verified.generation,
        bundleSha256: digest
      });
    } catch {
      return { ok: false, reason: 'trust_checkpoint_write_failed' };
    }
    if (advanced === true) {
      return { ...verified, checkpointAdvanced: true };
    }
    // A concurrent writer won. Re-read and re-verify against its generation.
  }
  return { ok: false, reason: 'trust_checkpoint_contention' };
}

module.exports = { bundleDigest, verifyAndAdvanceTrustCheckpoint };
