'use strict';

const { executeWithFailover } = require('./swarm-advance.cjs');

function ownDataObject(value, allowedKeys, rejectUnknown = true) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  try {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const snapshot = Object.create(null);
    for (const key of Reflect.ownKeys(descriptors)) {
      if (typeof key !== 'string') return null;
      if (!allowedKeys.has(key)) { if (rejectUnknown) return null; else continue; }
      const descriptor = descriptors[key];
      if (!Object.prototype.hasOwnProperty.call(descriptor, 'value')) return null;
      snapshot[key] = descriptor.value;
    }
    return snapshot;
  } catch {
    return null;
  }
}

function snapshotRoutes(value) {
  try {
    if (!Array.isArray(value)) return null;
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const length = descriptors.length && descriptors.length.value;
    if (!Number.isInteger(length) || length < 0 || length > 256) return null;
    const routes = [];
    for (let index = 0; index < length; index++) {
      const item = descriptors[String(index)];
      if (!item || !Object.prototype.hasOwnProperty.call(item, 'value')) return null;
      const route = ownDataObject(item.value, new Set(['id']), false);
      if (!route || (typeof route.id !== 'string' && typeof route.id !== 'number') ||
          (typeof route.id === 'number' && !Number.isFinite(route.id))) return null;
      routes.push(Object.freeze({ id: route.id }));
    }
    return Object.freeze(routes);
  } catch {
    return null;
  }
}

async function executeWithFailoverGuarded(input) {
  const config = ownDataObject(input, new Set([
    'routes', 'invoke', 'isRetryable', 'maxAttempts', 'sideEffecting', 'idempotencyKey'
  ]));
  if (!config || typeof config.invoke !== 'function' ||
      (config.isRetryable !== undefined && typeof config.isRetryable !== 'function')) {
    return { ok: false, code: 'FAILOVER_INPUT_INVALID', attempts: [] };
  }
  const routes = snapshotRoutes(config.routes);
  if (!routes) return { ok: false, code: 'FAILOVER_ROUTES_INVALID', attempts: [] };

  const maxAttempts = config.maxAttempts === undefined ? 2 : config.maxAttempts;
  const sideEffecting = config.sideEffecting === undefined ? false : config.sideEffecting;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 8 ||
      typeof sideEffecting !== 'boolean') {
    return { ok: false, code: 'FAILOVER_INPUT_INVALID', attempts: [] };
  }
  if (sideEffecting && maxAttempts > 1 &&
      (typeof config.idempotencyKey !== 'string' || !config.idempotencyKey.trim())) {
    return { ok: false, code: 'IDEMPOTENCY_KEY_REQUIRED', attempts: [] };
  }
  if (sideEffecting && config.idempotencyKey !== undefined &&
      (typeof config.idempotencyKey !== 'string' || !/^(?!.*\\)[\x21-\x7E]{1,256}$/.test(config.idempotencyKey))) {
    return { ok: false, code: 'IDEMPOTENCY_KEY_INVALID', attempts: [] };
  }

  const retryDecision = typeof config.isRetryable === 'function'
    ? error => { try { return config.isRetryable(error) === true; } catch { return false; } }
    : error => { try { return !!(error && error.retryable); } catch { return false; } };

  try {
    return await executeWithFailover({
      routes,
      invoke: (route, context) => config.invoke(route, Object.freeze({ ...context })),
      isRetryable: retryDecision,
      maxAttempts,
      sideEffecting,
      idempotencyKey: config.idempotencyKey
    });
  } catch {
    return { ok: false, code: 'FAILOVER_EXECUTION_INVALID', attempts: [] };
  }
}

module.exports = { executeWithFailoverGuarded };
