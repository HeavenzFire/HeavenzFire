'use strict';

const VALID_ACTIONS = new Set(['mesh:heartbeat', 'mesh:peer:connect', 'mesh:service:access', 'mesh:node:read']);

function evaluate(policy, request) {
  if (!policy || !Array.isArray(policy.rules) || !request) return { allowed: false, reason: 'invalid-policy-or-request' };
  if (!VALID_ACTIONS.has(request.action)) return { allowed: false, reason: 'unknown-action' };
  const rule = policy.rules.find(item =>
    item && item.effect === 'allow' &&
    item.action === request.action &&
    (item.subject === request.subject || item.subject === '*') &&
    (item.resource === request.resource || item.resource === '*')
  );
  return rule ? { allowed: true, reason: 'matched-explicit-allow', ruleId: rule.id || null }
    : { allowed: false, reason: 'no-explicit-allow' };
}

module.exports = { evaluate, VALID_ACTIONS };
