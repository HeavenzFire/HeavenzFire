'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
}

function isInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

function verifyEd25519(publicKey, payload, signature) {
  if (typeof publicKey !== 'string' || !publicKey.trim() || typeof signature !== 'string' || !signature.trim()) return false;
  try {
    return crypto.verify(null, Buffer.from(canonicalJson(payload)), publicKey, Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}

function approvalPayload(manifest) {
  return {
    toolId: manifest.toolId,
    version: manifest.version,
    adapterId: manifest.adapterId,
    adapterPath: manifest.adapterPath,
    adapterDigest: manifest.adapterDigest,
    inputSchema: manifest.inputSchema,
    scope: manifest.scope,
    risk: manifest.risk,
    approvalExpiresAt: manifest.approvalExpiresAt,
    costPolicy: manifest.costPolicy,
    sandboxProfile: manifest.sandboxProfile,
    timeoutMs: manifest.timeoutMs,
    maxOutputBytes: manifest.maxOutputBytes,
    enabled: manifest.enabled,
    approved: manifest.approved,
    egress: manifest.egress
  };
}

function attestationPayload(attestation) {
  return {
    adapterDigest: attestation.adapterDigest,
    sandboxProfile: attestation.sandboxProfile,
    sandboxImage: attestation.sandboxImage,
    isolationPolicy: attestation.isolationPolicy,
    egressMode: attestation.egressMode,
    filesystemMode: attestation.filesystemMode,
    networkIsolation: attestation.networkIsolation,
    hostVersion: attestation.hostVersion,
    issuedAt: attestation.issuedAt,
    expiresAt: attestation.expiresAt
  };
}

async function loadVerifiedAdapter({
  manifest,
  adapterRoot,
  approvalPublicKey,
  sandboxPublicKey,
  sandboxHost,
  now = () => Date.now(),
  maxArtifactBytes = 8 * 1024 * 1024
} = {}) {
  if (!manifest || manifest.enabled !== true || manifest.approved !== true) throw new Error('adapter_load_denied_not_approved');
  if (!Number.isFinite(manifest.approvalExpiresAt) || manifest.approvalExpiresAt <= now()) throw new Error('adapter_load_denied_approval_expired');
  if (manifest.costPolicy !== 'free_or_owned') throw new Error('adapter_load_denied_cost_policy');
  if (typeof manifest.sandboxProfile !== 'string' || !manifest.sandboxProfile.trim() || manifest.sandboxProfile.length > 128) throw new Error('adapter_load_denied_sandbox_profile');
  if (!Number.isInteger(manifest.timeoutMs) || manifest.timeoutMs < 100 || manifest.timeoutMs > 120000) throw new Error('adapter_load_denied_timeout_limit');
  if (!Number.isInteger(manifest.maxOutputBytes) || manifest.maxOutputBytes < 1 || manifest.maxOutputBytes > 1024 * 1024) throw new Error('adapter_load_denied_output_limit');
  if (!manifest.egress || manifest.egress.mode !== 'deny') throw new Error('adapter_load_denied_egress_policy');
  if (typeof manifest.adapterPath !== 'string' || !manifest.adapterPath || path.isAbsolute(manifest.adapterPath)) throw new Error('adapter_load_denied_invalid_path');
  if (!/^[a-f0-9]{64}$/i.test(manifest.adapterDigest || '')) throw new Error('adapter_load_denied_invalid_digest');
  if (!verifyEd25519(approvalPublicKey, approvalPayload(manifest), manifest.approvalSignature)) throw new Error('adapter_load_denied_invalid_approval_signature');
  if (!sandboxHost || typeof sandboxHost.start !== 'function') throw new Error('adapter_load_denied_sandbox_host_unavailable');

  const root = await fs.realpath(adapterRoot);
  const candidate = path.resolve(root, manifest.adapterPath);
  if (!isInside(root, candidate)) throw new Error('adapter_load_denied_path_escape');
  const stat = await fs.lstat(candidate);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink > 1 || stat.size > maxArtifactBytes) throw new Error('adapter_load_denied_unsafe_artifact');
  const real = await fs.realpath(candidate);
  if (!isInside(root, real)) throw new Error('adapter_load_denied_path_escape');
  const bytes = await fs.readFile(real);
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  if (digest !== manifest.adapterDigest.toLowerCase()) throw new Error('adapter_load_denied_digest_mismatch');

  const sandbox = await sandboxHost.start({
    artifactPath: real,
    artifactDigest: digest,
    toolId: manifest.toolId,
    sandboxProfile: manifest.sandboxProfile,
    network: { mode: 'deny', dns: 'deny' },
    filesystem: { mode: 'read-only', writablePaths: [] },
    environment: { inherit: false, allow: [] },
    limits: { timeoutMs: manifest.timeoutMs, outputBytes: manifest.maxOutputBytes }
  });
  if (!sandbox || typeof sandbox.invoke !== 'function' || typeof sandbox.close !== 'function') throw new Error('adapter_load_denied_invalid_sandbox_session');
  const attestation = sandbox.attestation;
  if (!attestation || attestation.adapterDigest !== digest ||
      attestation.sandboxProfile !== manifest.sandboxProfile ||
      !/^(?:[A-Za-z0-9][A-Za-z0-9._/:@-]{0,240}@sha256:[a-f0-9]{64}|sha256:[a-f0-9]{64})$/.test(attestation.sandboxImage || '') ||
      attestation.isolationPolicy !== 'docker-network-none-readonly-rootfs-cap-drop-all-no-new-privileges-nonroot-v1' ||
      attestation.egressMode !== 'deny' ||
      attestation.filesystemMode !== 'read-only' ||
      attestation.networkIsolation !== true ||
      !Number.isFinite(attestation.issuedAt) || attestation.issuedAt > now() + 30000 ||
      !Number.isFinite(attestation.expiresAt) || attestation.expiresAt <= now() ||
      attestation.expiresAt > now() + 5 * 60 * 1000 ||
      !verifyEd25519(sandboxPublicKey, attestationPayload(attestation), attestation.signature)) {
    try { await sandbox.close(); } catch {}
    throw new Error('adapter_load_denied_invalid_sandbox_attestation');
  }

  return Object.freeze({
    digest,
    pinned: true,
    sandboxed: true,
    egressMode: 'deny',
    invoke: (args, context) => sandbox.invoke(args, context),
    close: () => sandbox.close(),
    attestation: Object.freeze({ ...attestation })
  });
}

module.exports = { canonicalJson, approvalPayload, attestationPayload, verifyEd25519, loadVerifiedAdapter };
