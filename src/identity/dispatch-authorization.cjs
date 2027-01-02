'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {
  canonicalize,
  verifyAttestation
} = require('./index.cjs');

const PURPOSE = 'agent-hive-dispatch.v1';
const NONCE_PATTERN = /^[A-Za-z0-9_-]{32}$/;

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function manifestDigest(manifest) {
  return sha256(Buffer.from(canonicalize(manifest)));
}

/**
 * Durable single-host replay protection. O_EXCL is the atomic claim primitive:
 * exactly one process can create a nonce record. A crash after creation leaves
 * a reserved nonce, intentionally failing closed. Keep the store on a local,
 * durable filesystem; network filesystem semantics are not certified here.
 */
function createAtomicNonceStore(options = {}) {
  if (typeof options.directory !== 'string' || !options.directory.trim()) {
    throw new TypeError('nonce_store_directory_required');
  }
  const directory = path.resolve(options.directory);
  let closed = false;

  async function consume({ identityId, keyId, nonce, expiresAt }) {
    if (closed) throw new Error('nonce_store_closed');
    if (typeof identityId !== 'string' || !/^[A-Za-z0-9._-]{1,96}$/.test(identityId) ||
        typeof keyId !== 'string' || !keyId.startsWith('ed25519:') ||
        typeof nonce !== 'string' || !NONCE_PATTERN.test(nonce) ||
        !Number.isSafeInteger(expiresAt)) {
      throw new TypeError('nonce_record_invalid');
    }
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const key = sha256(Buffer.from([identityId, keyId, nonce].join('\n')));
    const file = path.join(directory, key + '.json');
    let handle;
    try {
      handle = await fs.open(file, 'wx', 0o600);
    } catch (error) {
      if (error && error.code === 'EEXIST') return { consumed: false, reason: 'attestation_replay' };
      throw error;
    }
    try {
      const record = JSON.stringify({
        schema: 'heavenzfire.identity-nonce.v1',
        identityId,
        keyId,
        nonce,
        expiresAt,
        reservedAt: Date.now()
      }) + '\n';
      await handle.writeFile(record, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    return { consumed: true };
  }

  return Object.freeze({
    consume,
    close() { closed = true; }
  });
}

/**
 * Each dispatch fetches current trust material. The deployment supplies an
 * out-of-band SHA-256 pin per identity; manifest changes are rejected until
 * the operator deliberately updates that pin. Revoked/retired keys are
 * rejected by verifyAttestation. No remote trust source is trusted by itself.
 */
function createIdentityDispatchAuthorizer(options = {}) {
  if (typeof options.resolveCredential !== 'function') {
    throw new TypeError('identity_credential_resolver_required');
  }
  if (typeof options.resolveTrust !== 'function') {
    throw new TypeError('identity_trust_resolver_required');
  }
  if (!options.nonceStore || typeof options.nonceStore.consume !== 'function') {
    throw new TypeError('durable_nonce_store_required');
  }
  if (!options.trustPins || typeof options.trustPins !== 'object' || Array.isArray(options.trustPins)) {
    throw new TypeError('identity_trust_pins_required');
  }

  return async function authorizeDispatch(request) {
    try {
      const credential = await options.resolveCredential(request);
      if (!credential || typeof credential.identityId !== 'string' || !credential.attestation) {
        return { decision: 0, taskId: request.taskId, approvalId: request.approvalId, label: 'abstain', reasons: ['identity_credential_missing'] };
      }
      const pin = options.trustPins[credential.identityId];
      if (typeof pin !== 'string' || !/^[a-f0-9]{64}$/.test(pin)) {
        return { decision: 0, taskId: request.taskId, approvalId: request.approvalId, label: 'abstain', reasons: ['identity_trust_pin_missing'] };
      }
      const trusted = await options.resolveTrust(credential.identityId);
      if (!trusted || !trusted.manifest || trusted.manifest.identityId !== credential.identityId) {
        return { decision: 0, taskId: request.taskId, approvalId: request.approvalId, label: 'abstain', reasons: ['identity_trust_material_missing'] };
      }
      const digest = manifestDigest(trusted.manifest);
      if (digest !== pin || (trusted.manifestSha256 && trusted.manifestSha256 !== digest)) {
        return { decision: 0, taskId: request.taskId, approvalId: request.approvalId, label: 'abstain', reasons: ['identity_trust_pin_mismatch'] };
      }
      const verdict = verifyAttestation(trusted.manifest, credential.attestation, {
        expectedPurpose: PURPOSE,
        ...(options.now === undefined ? {} : { now: options.now })
      });
      if (!verdict.ok || verdict.identityId !== credential.identityId) {
        return { decision: 0, taskId: request.taskId, approvalId: request.approvalId, label: 'abstain', reasons: [verdict.reason || 'identity_attestation_invalid'] };
      }
      const expected = {
        runId: request.runId,
        taskId: request.taskId,
        roleId: request.roleId,
        backendId: request.backendId,
        model: request.model,
        approvalId: request.approvalId === undefined ? null : request.approvalId,
        goalDigest: request.goalDigest
      };
      if (canonicalize(verdict.payload) !== canonicalize(expected)) {
        return { decision: 0, taskId: request.taskId, approvalId: request.approvalId, label: 'abstain', reasons: ['identity_attestation_scope_mismatch'] };
      }
      const consumed = await options.nonceStore.consume({
        identityId: verdict.identityId,
        keyId: verdict.keyId,
        nonce: verdict.nonce,
        expiresAt: credential.attestation.statement.expiresAt
      });
      if (!consumed || consumed.consumed !== true) {
        return { decision: 0, taskId: request.taskId, approvalId: request.approvalId, label: 'abstain', reasons: [consumed && consumed.reason || 'identity_nonce_not_consumed'] };
      }
      return {
        decision: 1,
        taskId: request.taskId,
        approvalId: request.approvalId,
        identityId: verdict.identityId,
        keyId: verdict.keyId,
        attestationNonceSha256: sha256(Buffer.from(verdict.nonce)),
        label: 'allow',
        reasons: []
      };
    } catch {
      return { decision: 0, taskId: request.taskId, approvalId: request.approvalId, label: 'abstain', reasons: ['identity_authorization_error'] };
    }
  };
}

module.exports = {
  PURPOSE,
  createAtomicNonceStore,
  createIdentityDispatchAuthorizer,
  manifestDigest
};
