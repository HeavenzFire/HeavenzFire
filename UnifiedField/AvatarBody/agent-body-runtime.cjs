'use strict';

const { createAvatarBody } = require('./avatar-body.cjs');

function createAgentBodyRuntime(options = {}) {
  const registry = options.registry;
  if (!registry || typeof registry.get !== 'function' || typeof registry.list !== 'function') {
    throw new TypeError('agent_embodiment_registry_required');
  }
  const createBody = typeof options.createBody === 'function' ? options.createBody : createAvatarBody;
  const bodies = new Map();

  function resolve(agentId = 'architect') {
    if (typeof agentId !== 'string' || !/^[a-z][a-z0-9-]{1,47}$/.test(agentId)) return null;
    const identity = registry.get(agentId);
    if (!identity) return null;
    if (!bodies.has(agentId)) {
      const bodyId = identity.embodiment.body.bodyId || agentId;
      bodies.set(agentId, createBody({ avatarId: bodyId }));
    }
    return bodies.get(agentId);
  }
  function listAgents() {
    return registry.list().map(identity => ({
      agentId: identity.agentId,
      displayName: identity.displayName,
      role: identity.role,
      embodiment: identity.embodiment,
      runtime: { bodyInitialized: bodies.has(identity.agentId), mode: 'simulated' }
    }));
  }
  function getEmbodiment(agentId) {
    const identity = registry.get(agentId);
    return identity || null;
  }
  function call(agentId, method, input) {
    const body = resolve(agentId);
    if (!body) return { ok: false, error: 'agent_not_found' };
    return body[method](input);
  }
  return Object.freeze({
    listAgents,
    getEmbodiment,
    getState: agentId => { const body = resolve(agentId); return body ? body.getState() : null; },
    getEvents: (agentId, after) => { const body = resolve(agentId); return body ? body.getEvents(after) : null; },
    getObservations: (agentId, limit) => { const body = resolve(agentId); return body ? body.getObservations(limit) : null; },
    observe: (agentId, input) => call(agentId, 'observe', input),
    move: (agentId, input) => call(agentId, 'move', input),
    setHardwareStatus: (agentId, input) => call(agentId, 'setHardwareStatus', input)
  });
}

module.exports = { createAgentBodyRuntime };
