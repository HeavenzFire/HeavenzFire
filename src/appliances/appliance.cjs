'use strict';

const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;
const ID = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const SAFE_OFF_CATEGORIES = new Set(['entertainment', 'decorative', 'noncritical_auxiliary']);
const CRITICAL_CATEGORIES = new Set([
  'refrigeration', 'freezer', 'medical', 'life_safety', 'cooking',
  'laundry', 'water_leak_protection', 'heating_protection'
]);
const TELEMETRY_FIELDS = new Set([
  'state', 'power_w', 'energy_kwh', 'temperature_c', 'humidity_pct',
  'voltage_v', 'current_a', 'last_seen'
]);

function plainObject(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new TypeError(name + ' must be a plain object');
  }
  return value;
}
function finite(value, name, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(name + ' is outside its permitted range');
  }
  return value;
}
function normalizeRegistry(entries) {
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 250) {
    throw new TypeError('registry must contain 1 to 250 explicitly enrolled appliances');
  }
  const seen = new Set();
  return new Map(entries.map((entry, index) => {
    plainObject(entry, 'registry[' + index + ']');
    if (typeof entry.id !== 'string' || !ID.test(entry.id)) throw new TypeError('invalid appliance id');
    if (seen.has(entry.id)) throw new TypeError('duplicate appliance id');
    seen.add(entry.id);
    if (typeof entry.entityId !== 'string' || !ENTITY_ID.test(entry.entityId)) throw new TypeError('invalid entityId');
    const category = entry.category;
    if (typeof category !== 'string' || !/^[a-z][a-z0-9_]{1,47}$/.test(category)) throw new TypeError('invalid appliance category');
    if (entry.owner !== 'Zach') throw new Error('ownership_not_verified');
    const safeOff = entry.safeOff === true;
    if (safeOff && (!SAFE_OFF_CATEGORIES.has(category) || CRITICAL_CATEGORIES.has(category))) {
      throw new Error('unsafe_off_policy_for_category');
    }
    const telemetry = entry.telemetry == null ? ['state'] : entry.telemetry;
    if (!Array.isArray(telemetry) || telemetry.length < 1 || telemetry.length > 8 ||
        telemetry.some(field => !TELEMETRY_FIELDS.has(field))) throw new TypeError('unsupported telemetry field');
    return [entry.id, Object.freeze({
      id: entry.id, entityId: entry.entityId, category, owner: 'Zach',
      safeOff, telemetry: Object.freeze([...new Set(telemetry)])
    })];
  }));
}

function normalizeTelemetry(registry, applianceId, sample, now = Date.now(), staleAfterMs = 120000) {
  const device = registry.get(applianceId);
  if (!device) throw new Error('appliance_not_enrolled');
  plainObject(sample, 'sample');
  if (!Number.isSafeInteger(sample.observedAt) || sample.observedAt < 0 ||
      !Number.isSafeInteger(now) || !Number.isSafeInteger(staleAfterMs) || staleAfterMs < 1000) {
    throw new TypeError('invalid telemetry timestamp or freshness policy');
  }
  const ageMs = now - sample.observedAt;
  if (ageMs < 0) throw new RangeError('telemetry timestamp is in the future');
  const data = Object.create(null);
  for (const key of Object.keys(sample)) {
    if (key === 'observedAt') continue;
    if (!device.telemetry.includes(key)) throw new Error('telemetry_field_not_allowlisted:' + key);
    const value = sample[key];
    if (key === 'state') {
      if (typeof value !== 'string' || !/^[a-z0-9 _-]{1,40}$/i.test(value)) throw new TypeError('invalid state');
      data.state = value;
    } else if (key === 'last_seen') {
      if (typeof value !== 'string' || value.length > 40) throw new TypeError('invalid last_seen');
      data.last_seen = value;
    } else {
      const ranges = {
        power_w: [0, 100000], energy_kwh: [0, 10000000],
        temperature_c: [-80, 250], humidity_pct: [0, 100],
        voltage_v: [0, 1000], current_a: [0, 1000]
      };
      data[key] = finite(value, key, ...ranges[key]);
    }
  }
  return Object.freeze({
    applianceId, category: device.category, observedAt: sample.observedAt,
    ageMs, freshness: ageMs > staleAfterMs ? 'stale' : 'fresh',
    telemetry: Object.freeze(data)
  });
}

// This stages a request for the existing Home Bridge approval queue.
// It never executes an appliance command and intentionally exposes no "turn_on"/start API.
async function stageSafeOff(bridge, registry, applianceId, request) {
  const device = registry.get(applianceId);
  if (!device) throw new Error('appliance_not_enrolled');
  if (!device.safeOff || !SAFE_OFF_CATEGORIES.has(device.category)) throw new Error('safe_off_not_permitted');
  if (!bridge || typeof bridge.requestActuation !== 'function') throw new TypeError('Home Bridge approval interface required');
  plainObject(request, 'request');
  if (typeof request.requestId !== 'string' || !/^[a-zA-Z0-9._-]{1,48}$/.test(request.requestId)) throw new TypeError('invalid requestId');
  if (typeof request.reason !== 'string' || request.reason.trim().length < 8 || request.reason.length > 240) {
    throw new TypeError('a bounded operator reason is required');
  }
  const approval = await bridge.requestActuation({
    entityId: device.entityId,
    service: 'turn_off',
    serviceData: {},
    requestId: request.requestId,
    reason: request.reason.trim(),
    applianceId: device.id
  });
  return Object.freeze({ staged: true, requiresHumanConfirmation: true, approval });
}

module.exports = { normalizeRegistry, normalizeTelemetry, stageSafeOff, SAFE_OFF_CATEGORIES, CRITICAL_CATEGORIES };
