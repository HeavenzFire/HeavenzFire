'use strict';
const DEFAULT_CURVE = Object.freeze([
  { minute: 0, brightness: 12, kelvin: 2200 }, { minute: 360, brightness: 28, kelvin: 2700 },
  { minute: 540, brightness: 72, kelvin: 4300 }, { minute: 720, brightness: 100, kelvin: 5200 },
  { minute: 900, brightness: 72, kelvin: 4300 }, { minute: 1080, brightness: 35, kelvin: 3000 },
  { minute: 1260, brightness: 18, kelvin: 2400 }, { minute: 1439, brightness: 12, kelvin: 2200 }
]);
function integer(value, name, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(name + ' must be an integer from ' + min + ' through ' + max);
  return value;
}
function normalizeCurve(curve = DEFAULT_CURVE) {
  if (!Array.isArray(curve) || curve.length < 2 || curve.length > 48) throw new TypeError('curve must contain 2 to 48 points');
  let previous = -1;
  return curve.map(point => {
    if (!point || typeof point !== 'object' || Array.isArray(point)) throw new TypeError('curve point must be an object');
    const minute = integer(point.minute, 'minute', 0, 1439);
    const brightness = integer(point.brightness, 'brightness', 1, 255);
    const kelvin = integer(point.kelvin, 'kelvin', 2200, 6500);
    if (minute <= previous) throw new RangeError('curve minutes must be strictly increasing');
    previous = minute;
    return Object.freeze({ minute, brightness, kelvin });
  });
}
function interpolate(a, b, minute, key) {
  return Math.round(a[key] + (b[key] - a[key]) * ((minute - a.minute) / (b.minute - a.minute)));
}
function planCircadianScene(localMinute, options = {}) {
  integer(localMinute, 'localMinute', 0, 1439);
  const curve = normalizeCurve(options.curve);
  let left = curve[0], right = curve[curve.length - 1];
  for (let i = 1; i < curve.length; i++) {
    if (localMinute <= curve[i].minute) { right = curve[i]; break; }
    left = curve[i];
  }
  return Object.freeze({
    scene: typeof options.sceneName === 'string' && /^[a-z0-9 _-]{1,48}$/i.test(options.sceneName) ? options.sceneName : 'circadian',
    localMinute, brightness: interpolate(left, right, localMinute, 'brightness'),
    color_temp_kelvin: interpolate(left, right, localMinute, 'kelvin'),
    transition: options.transitionSeconds == null ? 30 : integer(options.transitionSeconds, 'transitionSeconds', 0, 600)
  });
}
// Stages approvals only; execution remains behind Home Bridge's authenticated confirmation callback.
async function stageLightingScene(bridge, entityIds, scene, requestPrefix) {
  if (!bridge || typeof bridge.requestActuation !== 'function') throw new TypeError('a Home Bridge instance is required');
  if (!Array.isArray(entityIds) || entityIds.length < 1 || entityIds.length > 100) throw new TypeError('entityIds must contain 1 to 100 allowlisted lights');
  if (typeof requestPrefix !== 'string' || !/^[a-zA-Z0-9._-]{1,48}$/.test(requestPrefix)) throw new TypeError('requestPrefix is invalid');
  if (!scene || !Number.isSafeInteger(scene.brightness) || scene.brightness < 1 || scene.brightness > 255 ||
      !Number.isSafeInteger(scene.color_temp_kelvin) || scene.color_temp_kelvin < 2200 || scene.color_temp_kelvin > 6500 ||
      !Number.isSafeInteger(scene.transition) || scene.transition < 0 || scene.transition > 600) throw new TypeError('scene values are invalid');
  const unique = [...new Set(entityIds)];
  if (unique.length !== entityIds.length) throw new TypeError('duplicate light entity');
  const approvals = [];
  for (let i = 0; i < unique.length; i++) approvals.push(await bridge.requestActuation({
    entityId: unique[i], service: 'turn_on',
    serviceData: { brightness: scene.brightness, color_temp_kelvin: scene.color_temp_kelvin, transition: scene.transition },
    requestId: requestPrefix + '-' + String(i + 1).padStart(3, '0')
  }));
  return Object.freeze({ staged: approvals.length, requiresHumanConfirmation: true, approvals });
}
module.exports = { DEFAULT_CURVE, normalizeCurve, planCircadianScene, stageLightingScene };
