'use strict';

const { URL } = require('node:url');
const net = require('node:net');

const MODES = new Set(['local-only', 'hybrid']);
const ACTIONS = new Set(['inference', 'research', 'sync', 'artifact-fetch']);
const ID = /^[a-z][a-z0-9._-]{0,63}$/;
const ENV_NAME = /^[A-Z_][A-Z0-9_]{0,127}$/;
const DATA_CLASS = /^[a-z][a-z0-9._-]{0,63}$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

class BridgePolicyError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'BridgePolicyError';
    this.code = code;
  }
}

function normalizeDataClasses(values) {
  if (!Array.isArray(values) || values.length < 1 || values.length > 32) {
    throw new BridgePolicyError('invalid-data-classes', 'dataClasses must contain 1..32 entries');
  }
  const unique = [...new Set(values)];
  if (unique.some(value => typeof value !== 'string' || !DATA_CLASS.test(value))) {
    throw new BridgePolicyError('invalid-data-classes', 'dataClasses contains an invalid label');
  }
  return unique.sort();
}

function validateProvider(provider, onlineHostAllowlist) {
  if (!provider || typeof provider !== 'object' || Array.isArray(provider)) {
    throw new BridgePolicyError('invalid-provider', 'provider must be an object');
  }
  if (!ID.test(provider.id || '')) {
    throw new BridgePolicyError('invalid-provider-id', 'provider id is invalid');
  }
  if (!['local', 'online'].includes(provider.kind)) {
    throw new BridgePolicyError('invalid-provider-kind', 'provider kind must be local or online');
  }
  if (typeof provider.endpoint !== 'string' || provider.endpoint.length > 2048) {
    throw new BridgePolicyError('invalid-endpoint', 'provider endpoint is required');
  }
  let endpoint;
  try { endpoint = new URL(provider.endpoint); }
  catch { throw new BridgePolicyError('invalid-endpoint', 'provider endpoint must be an absolute URL'); }
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new BridgePolicyError('unsafe-endpoint', 'endpoint credentials, query strings, and fragments are forbidden');
  }
  if (provider.credentialEnv != null &&
      (typeof provider.credentialEnv !== 'string' || !ENV_NAME.test(provider.credentialEnv))) {
    throw new BridgePolicyError('invalid-credential-reference', 'credentialEnv must be an environment-variable name, never a secret value');
  }
  if (provider.kind === 'local') {
    if (!['http:', 'https:'].includes(endpoint.protocol) || !LOCAL_HOSTS.has(endpoint.hostname.toLowerCase())) {
      throw new BridgePolicyError('local-endpoint-not-loopback', 'local providers must use a loopback endpoint');
    }
  } else {
    const host = endpoint.hostname.toLowerCase();
    if (endpoint.protocol !== 'https:' || (endpoint.port && endpoint.port !== '443') ||
        net.isIP(host.replace(/^\[|\]$/g, '')) || !onlineHostAllowlist.has(host)) {
      throw new BridgePolicyError('online-endpoint-not-allowlisted', 'online providers require HTTPS on an exact allowlisted hostname and standard port');
    }
  }
  return Object.freeze({
    id: provider.id,
    kind: provider.kind,
    endpoint: endpoint.toString().replace(/\/$/, ''),
    hostname: endpoint.hostname.toLowerCase(),
    model: typeof provider.model === 'string' ? provider.model : null,
    credentialEnv: provider.credentialEnv || null
  });
}

function validateConsent(consent, request, now) {
  if (!consent || typeof consent !== 'object' || Array.isArray(consent)) return false;
  if (consent.status !== 'active' ||
      consent.subject !== request.subject ||
      consent.providerId !== request.provider.id ||
      consent.action !== request.action ||
      consent.purpose !== request.purpose ||
      typeof consent.expiresAt !== 'string' ||
      !Number.isFinite(Date.parse(consent.expiresAt)) ||
      Date.parse(consent.expiresAt) <= now) return false;
  let granted;
  try { granted = normalizeDataClasses(consent.dataClasses); }
  catch { return false; }
  return request.dataClasses.every(value => granted.includes(value));
}

class HybridBridgePolicy {
  constructor({ onlineHostAllowlist = [], adapters = {}, audit, now = Date.now } = {}) {
    if (!Array.isArray(onlineHostAllowlist)) throw new TypeError('onlineHostAllowlist must be an array');
    if (typeof audit !== 'function') throw new TypeError('audit callback is required');
    if (typeof now !== 'function') throw new TypeError('now must be a function');
    this.onlineHostAllowlist = new Set(onlineHostAllowlist.map(host => String(host).toLowerCase()));
    this.adapters = new Map(Object.entries(adapters));
    this.audit = audit;
    this.now = now;
  }

  async dispatch({ mode, subject = 'local-user', action = 'inference', purpose, dataClasses, provider, consent = null, payload }) {
    let normalizedProvider;
    let normalizedClasses;
    let adapterStarted = false;
    const at = new Date(this.now()).toISOString();

    try {
      if (!MODES.has(mode)) throw new BridgePolicyError('invalid-mode', 'mode must be local-only or hybrid');
      if (!ACTIONS.has(action)) throw new BridgePolicyError('invalid-action', 'action is not supported');
      if (typeof subject !== 'string' || !subject.trim() || subject.length > 128) {
        throw new BridgePolicyError('invalid-subject', 'subject is invalid');
      }
      if (typeof purpose !== 'string' || !purpose.trim() || purpose.length > 256) {
        throw new BridgePolicyError('invalid-purpose', 'a specific purpose is required');
      }
      normalizedClasses = normalizeDataClasses(dataClasses);
      normalizedProvider = validateProvider(provider, this.onlineHostAllowlist);
      if (normalizedProvider.kind === 'online') {
        if (mode !== 'hybrid') throw new BridgePolicyError('online-disabled', 'online providers are disabled in local-only mode');
        if (!validateConsent(consent, { subject, provider: normalizedProvider, action, purpose, dataClasses: normalizedClasses }, this.now())) {
          throw new BridgePolicyError('consent-not-granted', 'no exact, active, unexpired consent grant matches this request');
        }
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
          (!Object.prototype.hasOwnProperty.call(payload, 'messages') &&
           !Object.prototype.hasOwnProperty.call(payload, 'input'))) {
        throw new BridgePolicyError('invalid-payload', 'payload must contain messages or input');
      }
      const adapter = this.adapters.get(normalizedProvider.id);
      if (typeof adapter !== 'function') throw new BridgePolicyError('adapter-unavailable', 'no adapter is registered for this provider');

      await this.audit(Object.freeze({
        at, decision: 'allow', reason: 'explicit-policy-allow', subject,
        providerId: normalizedProvider.id, providerKind: normalizedProvider.kind,
        destinationHost: normalizedProvider.hostname, action, purpose,
        dataClasses: normalizedClasses
      }));

      // The adapter receives the selected endpoint and payload, never the consent record.
      // This module does not read, persist, or log credential values.
      adapterStarted = true;
      return await adapter(Object.freeze({
        endpoint: normalizedProvider.endpoint,
        model: normalizedProvider.model,
        credentialEnv: normalizedProvider.credentialEnv,
        payload
      }));
    } catch (error) {
      const policyError = error instanceof BridgePolicyError
        ? error
        : new BridgePolicyError('dispatch-failed', 'provider dispatch failed');
      try {
        await this.audit(Object.freeze({
          at, decision: adapterStarted ? 'error' : 'deny', reason: policyError.code,
          subject: typeof subject === 'string' ? subject : 'invalid',
          providerId: normalizedProvider?.id || (provider && typeof provider.id === 'string' ? provider.id : 'unknown'),
          providerKind: normalizedProvider?.kind || (provider && typeof provider.kind === 'string' ? provider.kind : 'unknown'),
          destinationHost: normalizedProvider?.hostname || 'unknown',
          action: typeof action === 'string' ? action : 'invalid',
          purpose: typeof purpose === 'string' ? purpose : 'invalid',
          dataClasses: normalizedClasses || []
        }));
      } catch {
        throw new BridgePolicyError('audit-unavailable', 'audit recording failed; dispatch was blocked');
      }
      throw policyError;
    }
  }
}

module.exports = { HybridBridgePolicy, BridgePolicyError, validateProvider, validateConsent, normalizeDataClasses };
