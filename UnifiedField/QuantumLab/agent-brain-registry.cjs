'use strict';

// Explicit, fail-closed inference identity for every canonical role.
// These are configured routes, not proof that a model is currently online.
// Successful provider responses are receipted separately by the orchestrator.
const { ROLES } = require('../FieldCore/agent-role-registry.cjs');

const ROLE_BRAINS = Object.freeze({
  'architect': Object.freeze({ workerId: 'hf-role-architect', roleId: 'architect', provider: 'ollama-local-openai-compatible', model: 'qwen2.5:0.5b', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'planner': Object.freeze({ workerId: 'hf-role-planner', roleId: 'planner', provider: 'ollama-local-openai-compatible', model: 'heavenzfire-runtime:latest', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'researcher': Object.freeze({ workerId: 'hf-role-researcher', roleId: 'researcher', provider: 'ollama-local-openai-compatible', model: 'heavenzfire:latest', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'requirements': Object.freeze({ workerId: 'hf-role-requirements', roleId: 'requirements', provider: 'ollama-local-openai-compatible', model: 'llama3.2:1b', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'designer': Object.freeze({ workerId: 'hf-role-designer', roleId: 'designer', provider: 'ollama-local-openai-compatible', model: 'qwen2.5:0.5b', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'builder': Object.freeze({ workerId: 'hf-role-builder', roleId: 'builder', provider: 'ollama-local-openai-compatible', model: 'heavenzfire-runtime:latest', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'integrator': Object.freeze({ workerId: 'hf-role-integrator', roleId: 'integrator', provider: 'ollama-local-openai-compatible', model: 'heavenzfire:latest', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'test-engineer': Object.freeze({ workerId: 'hf-role-test-engineer', roleId: 'test-engineer', provider: 'ollama-local-openai-compatible', model: 'llama3.2:1b', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'security-reviewer': Object.freeze({ workerId: 'hf-role-security-reviewer', roleId: 'security-reviewer', provider: 'ollama-local-openai-compatible', model: 'qwen2.5:0.5b', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'adversarial-verifier': Object.freeze({ workerId: 'hf-role-adversarial-verifier', roleId: 'adversarial-verifier', provider: 'ollama-local-openai-compatible', model: 'heavenzfire-runtime:latest', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'reliability-engineer': Object.freeze({ workerId: 'hf-role-reliability-engineer', roleId: 'reliability-engineer', provider: 'ollama-local-openai-compatible', model: 'heavenzfire:latest', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'performance-analyst': Object.freeze({ workerId: 'hf-role-performance-analyst', roleId: 'performance-analyst', provider: 'ollama-local-openai-compatible', model: 'llama3.2:1b', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'documentation': Object.freeze({ workerId: 'hf-role-documentation', roleId: 'documentation', provider: 'ollama-local-openai-compatible', model: 'qwen2.5:0.5b', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'evidence-auditor': Object.freeze({ workerId: 'hf-role-evidence-auditor', roleId: 'evidence-auditor', provider: 'ollama-local-openai-compatible', model: 'heavenzfire-runtime:latest', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'release-manager': Object.freeze({ workerId: 'hf-role-release-manager', roleId: 'release-manager', provider: 'ollama-local-openai-compatible', model: 'heavenzfire:latest', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' }),
  'synthesis': Object.freeze({ workerId: 'hf-role-synthesis', roleId: 'synthesis', provider: 'ollama-local-openai-compatible', model: 'llama3.2:1b', endpoint: 'http://127.0.0.1:11434', routePath: '/v1/chat/completions' })
});

function validateRoleBrains(roles = ROLES, brains = ROLE_BRAINS) {
  if (!Array.isArray(roles) || roles.length !== 16) throw new TypeError('brain_registry_requires_16_roles');
  const ids = new Set(roles.map(role => role.id));
  const keys = Object.keys(brains || {});
  if (keys.length !== roles.length || keys.some(id => !ids.has(id))) throw new Error('brain_registry_role_set_mismatch');
  for (const role of roles) {
    const brain = brains[role.id];
    if (!brain || brain.roleId !== role.id || brain.workerId !== 'hf-role-' + role.id) throw new Error('brain_identity_invalid:' + role.id);
    if (typeof brain.provider !== 'string' || !brain.provider.trim()) throw new Error('brain_provider_missing:' + role.id);
    if (typeof brain.model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/.test(brain.model)) throw new Error('brain_model_invalid:' + role.id);
    if (typeof brain.endpoint !== 'string' || !/^http:\/\/127\.0\.0\.1:11434$/.test(brain.endpoint)) throw new Error('brain_endpoint_invalid:' + role.id);
    if (brain.routePath !== '/v1/chat/completions') throw new Error('brain_route_invalid:' + role.id);
  }
  return true;
}

validateRoleBrains();
module.exports = Object.freeze({ ROLE_BRAINS, validateRoleBrains });
