'use strict';

const { negotiateRoute, executeWithFailover } = require('./swarm-advance.cjs');

function createSwarmDispatchAdapter({
  providers,
  policy = {},
  invoke,
  isRetryable = error => Boolean(error && error.retryable),
  maxAttempts = 8
} = {}) {
  if (!Array.isArray(providers) || typeof invoke !== 'function') {
    throw new TypeError('swarm_dispatch_adapter_configuration_invalid');
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 8) {
    throw new TypeError('swarm_dispatch_max_attempts_must_be_1_to_8');
  }
  const catalog = providers.map(provider => Object.freeze({ ...provider }));
  return Object.freeze({
    async dispatch({ task, sideEffecting = false, idempotencyKey = null, policy: taskPolicy = null } = {}) {
      const plan = negotiateRoute({ task, providers: catalog, policy: taskPolicy || policy });
      if (!plan.ok) return { ok: false, code: plan.code, plan };
      if (sideEffecting && plan.orderedCandidates.length > 1 &&
          (typeof idempotencyKey !== 'string' || !idempotencyKey.trim() || idempotencyKey.length > 256)) {
        return { ok: false, code: 'IDEMPOTENCY_KEY_REQUIRED', plan };
      }
      const eligible = new Set(plan.orderedCandidates);
      const routes = catalog.filter(provider => eligible.has(provider.id));
      const result = await executeWithFailover({
        routes,
        maxAttempts: Math.min(maxAttempts, routes.length),
        isRetryable,
        invoke: provider => invoke(provider, {
          task,
          idempotencyKey: idempotencyKey || null
        })
      });
      return { ...result, plan };
    }
  });
}

module.exports = { createSwarmDispatchAdapter };
