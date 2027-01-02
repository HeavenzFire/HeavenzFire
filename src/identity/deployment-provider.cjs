'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const Module = require('node:module');
const path = require('node:path');

function abstain(request, reason) {
  return {
    decision: 0,
    taskId: request && request.taskId,
    approvalId: request && request.approvalId,
    label: 'abstain',
    reasons: [reason]
  };
}

function createIdentityDispatchGate(identityProvider, authorizeAdmission) {
  if (!identityProvider || typeof identityProvider.authorizeDispatch !== 'function' ||
      typeof authorizeAdmission !== 'function') {
    throw new TypeError('identity_and_admission_providers_required');
  }

  return async function authorize(request) {
    try {
      const identity = await identityProvider.authorizeDispatch(request);
      if (!identity || identity.decision !== 1 ||
          identity.taskId !== request.taskId ||
          identity.approvalId !== request.approvalId ||
          typeof identity.identityId !== 'string' ||
          typeof identity.keyId !== 'string') {
        return abstain(request, 'identity_authorization_not_verified');
      }

      const admission = await authorizeAdmission(request);
      if (!admission || admission.decision !== 1 ||
          admission.taskId !== request.taskId ||
          admission.approvalId !== request.approvalId) {
        return abstain(request, 'autonomy_admission_not_allowed');
      }

      return {
        ...admission,
        taskId: request.taskId,
        approvalId: request.approvalId,
        identityId: identity.identityId,
        keyId: identity.keyId,
        attestationNonceSha256: identity.attestationNonceSha256,
        trustGeneration: identity.trustGeneration === undefined
          ? identityProvider.trustGeneration
          : identity.trustGeneration
      };
    } catch {
      return abstain(request, 'identity_dispatch_gate_error');
    }
  };
}

async function loadPinnedIdentityProvider({
  modulePath,
  moduleSha256,
  workspace
} = {}) {
  if (typeof modulePath !== 'string' || !path.isAbsolute(modulePath) ||
      typeof workspace !== 'string' || !path.isAbsolute(workspace) ||
      typeof moduleSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(moduleSha256)) {
    throw new TypeError('identity_provider_pin_configuration_invalid');
  }

  const root = await fs.realpath(workspace);
  const target = path.resolve(modulePath);
  const relativeTarget = path.relative(root, target);
  if (!relativeTarget || relativeTarget === '..' ||
      relativeTarget.startsWith('..' + path.sep) || path.isAbsolute(relativeTarget)) {
    throw new Error('identity_provider_path_outside_workspace');
  }

  const stat = await fs.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error('identity_provider_must_be_regular_file');
  }

  const resolved = await fs.realpath(target);
  const relativeResolved = path.relative(root, resolved);
  if (!relativeResolved || relativeResolved === '..' ||
      relativeResolved.startsWith('..' + path.sep) || path.isAbsolute(relativeResolved)) {
    throw new Error('identity_provider_realpath_outside_workspace');
  }

  // Compile the exact byte snapshot that was hashed. Do not reopen the path with
  // require(): that would introduce a TOCTOU window and honor mutable require.cache.
  const bytes = await fs.readFile(resolved);
  const actual = crypto.createHash('sha256').update(bytes).digest();
  if (!crypto.timingSafeEqual(actual, Buffer.from(moduleSha256, 'hex'))) {
    throw new Error('identity_provider_digest_mismatch');
  }

  const providerModule = new Module(resolved, module);
  providerModule.filename = resolved;
  providerModule.paths = Module._nodeModulePaths(path.dirname(resolved));
  providerModule._compile(bytes.toString('utf8'), resolved);
  const loaded = providerModule.exports;

  if (!loaded || typeof loaded.createIdentityAuthorizationProvider !== 'function') {
    throw new TypeError('identity_provider_factory_missing');
  }

  const provider = await loaded.createIdentityAuthorizationProvider();
  if (!provider || typeof provider.authorizeDispatch !== 'function' ||
      typeof provider.close !== 'function' ||
      !Number.isSafeInteger(provider.trustGeneration) || provider.trustGeneration < 1 ||
      typeof provider.checkpointRevision !== 'string' || !provider.checkpointRevision.trim()) {
    throw new TypeError('identity_provider_contract_invalid');
  }

  return Object.freeze(provider);
}

module.exports = {
  createIdentityDispatchGate,
  loadPinnedIdentityProvider
};
