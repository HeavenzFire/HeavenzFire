'use strict';

const { negotiateRoute, executeWithFailover, createCircuitBreaker } = require('./swarm-advance.cjs');

function createSwarmDispatchAdapter({
  providers,
  policy = {},
  invoke,
  isRetryable = error => Boolean(error && error.retryable),
  maxAttempts = 8,
  breakerOptions = {}
} = {}) {
  if (!Array.isArray(providers) || typeof invoke !== 'function') {
    throw new TypeError('swarm_dispatch_adapter_configuration_invalid');
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 8) {
    throw new TypeError('swarm_dispatch_max_attempts_must_be_1_to_8');
  }
  const ids = providers.map(provider => provider && provider.id);
  if (ids.some(id => typeof id !== 'string' || !id.trim()) || new Set(ids).size !== ids.length) {
    throw new TypeError('swarm_dispatch_provider_ids_must_be_unique_nonempty_strings');
  }

  const catalog = providers.map(provider => Object.freeze({ ...provider }));
  const breakers = new Map(catalog.map(provider => [
    provider.id,
    createCircuitBreaker(breakerOptions)
  ]));

  return Object.freeze({
    async dispatch({ task, sideEffecting = false, idempotencyKey = null, policy: taskPolicy = null } = {}) {
      const eligibleCatalog = catalog.map(provider => ({
        ...provider,
        circuitOpen: provider.circuitOpen === true || breakers.get(provider.id).snapshot().state === 'OPEN'
      }));
      const plan = negotiateRoute({ task, providers: eligibleCatalog, policy: taskPolicy || policy });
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
        invoke: async provider => {
          const breaker = breakers.get(provider.id);
          const admission = breaker.acquire();
          if (!admission.allowed) {
            throw Object.assign(new Error('provider_circuit_open'), { retryable: true, circuitSkipped: true });
          }
          try {
            const response = await invoke(provider, {
              task,
              idempotencyKey: idempotencyKey || null,
              circuitProbe: admission.probe
            });
            if (!response || response.ok !== true) {
              const error = Object.assign(new Error('route_returned_non_success'), {
                retryable: Boolean(response && response.retryable)
              });
              if (isRetryable(error)) breaker.recordFailure();
              throw error;
            }
            breaker.recordSuccess();
            return response;
          } catch (error) {
            if (!error || error.message !== 'route_returned_non_success') {
              if (isRetryable(error)) breaker.recordFailure();
            }
            throw error;
          }
        }
      });
      return { ...result, plan };
    },
    health() {
      return Object.fromEntries([...breakers.entries()].map(([id, breaker]) => [id, breaker.snapshot()]));
    }
  });
}

module.exports = { createSwarmDispatchAdapter };
