'use strict';
const { sha256, deepFreeze } = require('./canonical.cjs');
const NAME = /^[a-z][a-z0-9]*(?:[.:_-][a-z0-9]+)*$/;
function createPolicy(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('policy must be an object');
  if (typeof input.subject !== 'string' || !input.subject.trim()) throw new TypeError('subject is required');
  if (!Array.isArray(input.grants)) throw new TypeError('grants must be an array');
  const grants = [...new Set(input.grants)];
  for (const grant of grants) if (typeof grant !== 'string' || !NAME.test(grant)) throw new TypeError('invalid capability name');
  const policy = { version: 1, subject: input.subject, grants: grants.sort(), expires_utc: input.expires_utc ?? null };
  if (policy.expires_utc !== null && (typeof policy.expires_utc !== 'string' || !Number.isFinite(Date.parse(policy.expires_utc)))) throw new TypeError('expires_utc must be a valid timestamp');
  return deepFreeze({ ...policy, policy_hash: sha256(policy) });
}
function authorize(policy, capability, now = Date.now()) {
  if (!policy || !Array.isArray(policy.grants) || typeof policy.policy_hash !== 'string') return { allowed: false, reason: 'INVALID_POLICY' };
  const { policy_hash, ...body } = policy;
  if (sha256(body) !== policy_hash) return { allowed: false, reason: 'POLICY_TAMPERED' };
  if (typeof capability !== 'string' || !NAME.test(capability)) return { allowed: false, reason: 'INVALID_CAPABILITY' };
  if (policy.expires_utc !== null && Date.parse(policy.expires_utc) <= now) return { allowed: false, reason: 'EXPIRED' };
  return policy.grants.includes(capability) ? { allowed: true, subject: policy.subject, capability, policy_hash } : { allowed: false, reason: 'NOT_GRANTED' };
}
module.exports = { createPolicy, authorize };
