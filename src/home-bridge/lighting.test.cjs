'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_CURVE, normalizeCurve, planCircadianScene, stageLightingScene } = require('./lighting.cjs');
test('default curve interpolates daylight and evening deterministically', () => {
  assert.deepEqual(planCircadianScene(720), { scene:'circadian', localMinute:720, brightness:100, color_temp_kelvin:5200, transition:30 });
  const morning = planCircadianScene(450), evening = planCircadianScene(1140);
  assert.ok(morning.brightness > 28 && morning.brightness < 72);
  assert.ok(morning.color_temp_kelvin > 2700 && morning.color_temp_kelvin < 4300);
  assert.ok(evening.color_temp_kelvin < morning.color_temp_kelvin);
  assert.deepEqual(planCircadianScene(450), planCircadianScene(450));
  assert.equal(DEFAULT_CURVE.length, 8);
});
test('curve rejects malformed, unsorted, duplicate, and unsafe values', () => {
  assert.throws(() => normalizeCurve([]), /2 to 48/);
  assert.throws(() => normalizeCurve([{minute:10,brightness:1,kelvin:3000},{minute:10,brightness:2,kelvin:3000}]), /strictly increasing/);
  assert.throws(() => normalizeCurve([{minute:0,brightness:0,kelvin:3000},{minute:1,brightness:2,kelvin:3000}]), /brightness/);
  assert.throws(() => normalizeCurve([{minute:0,brightness:1,kelvin:1000},{minute:1,brightness:2,kelvin:3000}]), /kelvin/);
  assert.throws(() => normalizeCurve([{minute:0,brightness:1,kelvin:3000},{minute:1440,brightness:2,kelvin:3000}]), /minute/);
});
test('planner validates time, transition, and scene label', () => {
  assert.throws(() => planCircadianScene(-1), /localMinute/);
  assert.throws(() => planCircadianScene(1440), /localMinute/);
  assert.throws(() => planCircadianScene(600, {transitionSeconds:601}), /transitionSeconds/);
  assert.equal(planCircadianScene(600, {sceneName:'Quiet Night'}).scene, 'Quiet Night');
  assert.equal(planCircadianScene(600, {sceneName:'../unsafe'}).scene, 'circadian');
});
test('staging submits allowlist approvals and never executes them', async () => {
  const requests = [];
  const bridge = { async requestActuation(input) { requests.push(input); return {approvalId:'approval-' + requests.length}; } };
  const result = await stageLightingScene(bridge, ['light.office','light.kitchen'], planCircadianScene(720), 'iot18-test');
  assert.equal(result.staged, 2); assert.equal(result.requiresHumanConfirmation, true);
  assert.equal(requests.length, 2); assert.equal(requests[0].service, 'turn_on');
  assert.equal(requests[0].serviceData.color_temp_kelvin, 5200);
  assert.equal(requests[1].requestId, 'iot18-test-002');
  assert.equal(typeof bridge.confirmAndExecute, 'undefined');
});
test('staging rejects duplicates, malformed scenes, and invalid request IDs', async () => {
  const bridge = { async requestActuation() { throw new Error('must not be called'); } };
  const scene = planCircadianScene(600);
  await assert.rejects(stageLightingScene(bridge, ['light.office','light.office'], scene, 'iot18'), /duplicate/);
  await assert.rejects(stageLightingScene(bridge, ['light.office'], {...scene,brightness:999}, 'iot18'), /scene values/);
  await assert.rejects(stageLightingScene(bridge, ['light.office'], scene, '../bad'), /requestPrefix/);
  await assert.rejects(stageLightingScene(bridge, [], scene, 'iot18'), /1 to 100/);
});
test('staging stops on first rejected allowlist request', async () => {
  let calls = 0;
  const bridge = { async requestActuation() { calls++; throw new Error('device_not_allowlisted'); } };
  await assert.rejects(stageLightingScene(bridge, ['light.unknown'], planCircadianScene(600), 'iot18'), /not_allowlisted/);
  assert.equal(calls, 1);
});
