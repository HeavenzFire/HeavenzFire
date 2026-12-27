'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeRegistry, normalizeTelemetry, stageSafeOff } = require('./appliance.cjs');

const entries = [
  { id:'tv-01', entityId:'switch.tv_power', owner:'Zach', category:'entertainment', safeOff:true, telemetry:['state','power_w','energy_kwh'] },
  { id:'fridge-01', entityId:'sensor.fridge_temp', owner:'Zach', category:'refrigeration', safeOff:false, telemetry:['state','temperature_c','power_w'] }
];

test('registry admits explicitly Zach-owned appliances and freezes policy', () => {
  const registry = normalizeRegistry(entries);
  assert.equal(registry.size, 2);
  assert.equal(registry.get('tv-01').safeOff, true);
  assert.equal(Object.isFrozen(registry.get('tv-01')), true);
});
test('registry rejects non-Zach ownership, duplicate IDs and unsafe critical cutoffs', () => {
  assert.throws(() => normalizeRegistry([{...entries[0], owner:'unknown'}]), /ownership_not_verified/);
  assert.throws(() => normalizeRegistry([entries[0], entries[0]]), /duplicate/);
  assert.throws(() => normalizeRegistry([{...entries[1], safeOff:true}]), /unsafe_off_policy/);
  assert.throws(() => normalizeRegistry([{...entries[0], entityId:'../bad'}]), /entityId/);
});
test('telemetry is allowlisted, range-checked and freshness-labelled', () => {
  const registry = normalizeRegistry(entries);
  const fresh = normalizeTelemetry(registry, 'fridge-01', {observedAt:100000, state:'cooling', temperature_c:3.5, power_w:80}, 110000);
  assert.equal(fresh.freshness, 'fresh');
  assert.equal(fresh.telemetry.temperature_c, 3.5);
  const stale = normalizeTelemetry(registry, 'fridge-01', {observedAt:100000, temperature_c:4}, 300001);
  assert.equal(stale.freshness, 'stale');
  assert.throws(() => normalizeTelemetry(registry, 'fridge-01', {observedAt:100000, temperature_c:300}, 100001), /temperature_c/);
  assert.throws(() => normalizeTelemetry(registry, 'fridge-01', {observedAt:100000, serial_number:'secret'}, 100001), /not_allowlisted/);
  assert.throws(() => normalizeTelemetry(registry, 'missing', {observedAt:100000}, 100001), /not_enrolled/);
});
test('safe-off only stages a human approval for explicitly eligible noncritical appliances', async () => {
  const registry = normalizeRegistry(entries), calls = [];
  const bridge = { async requestActuation(request) { calls.push(request); return {approvalId:'a-1'}; } };
  const result = await stageSafeOff(bridge, registry, 'tv-01', {requestId:'iot22-test', reason:'Operator requested shutdown'});
  assert.equal(result.staged, true);
  assert.equal(result.requiresHumanConfirmation, true);
  assert.equal(result.operatorReason, 'Operator requested shutdown');
  assert.deepEqual(Object.keys(calls[0]).sort(), ['entityId','requestId','service','serviceData']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].service, 'turn_off');
  assert.equal(calls[0].entityId, 'switch.tv_power');
  assert.equal(typeof bridge.confirmAndExecute, 'undefined');
  await assert.rejects(stageSafeOff(bridge, registry, 'fridge-01', {requestId:'x',reason:'Operator requested shutdown'}), /safe_off_not_permitted/);
});
test('no start/on action is exposed and malformed approval requests fail closed', async () => {
  const registry = normalizeRegistry(entries);
  const bridge = { async requestActuation() { throw new Error('should not be called'); } };
  assert.equal('stageStart' in require('./appliance.cjs'), false);
  await assert.rejects(stageSafeOff(bridge, registry, 'tv-01', {requestId:'../bad',reason:'Operator requested shutdown'}), /requestId/);
  await assert.rejects(stageSafeOff(bridge, registry, 'tv-01', {requestId:'valid-1234',reason:'no'}), /reason/);
});
