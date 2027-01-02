'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSensoryEngine, MODALITIES } = require('./sensory-engine.cjs');

function make(overrides = {}) {
  let t = 1700000000000;
  return { engine: createSensoryEngine({ now: () => t, monotonic: () => t }), advance: ms => { t += ms; } };
}
test('declares all seven required sensory modalities and units', () => {
  assert.deepEqual(Object.keys(MODALITIES), ['vision','hearing','touch','temperature','proprioception','interoception','vestibular']);
  assert.equal(MODALITIES.temperature.unit, 'degC');
  assert.equal(MODALITIES.touch.unit, 'kPa');
});
test('starts with honest emulation and no claimed hardware or permissions', () => {
  const {engine} = make(), s = engine.getState();
  assert.equal(s.mode, 'emulation');
  assert.equal(s.channels.vision.status, 'unavailable');
  assert.equal(s.permissions.camera, 'not_requested');
  assert.equal(s.privacy.rawAudioPersisted, false);
  assert.equal(s.physicalActuationEnabled, false);
});
test('records timestamped observation and heavenzfire.event.v1 event', () => {
  const {engine} = make();
  const r = engine.observe({modality:'vision',sensorId:'camera.front',value:{objects:2},unit:'normalized_feature',source:'emulation',confidence:.8});
  assert.equal(r.ok, true);
  assert.equal(r.observation.confidence, .8);
  assert.equal(engine.getEvents()[0].schema, 'heavenzfire.event.v1');
  assert.equal(engine.getEvents()[0].type, 'sensory.observation');
});
test('rejects unsupported modality, malformed sensor, confidence, units and sample rate', () => {
  const {engine} = make();
  assert.equal(engine.observe({modality:'smell',sensorId:'x',value:1,unit:'x'}).error,'modality_unsupported');
  assert.equal(engine.observe({modality:'vision',sensorId:'bad id',value:1,unit:'x'}).error,'sensor_id_invalid');
  assert.equal(engine.observe({modality:'vision',sensorId:'cam',value:1,unit:'x',confidence:2}).error,'confidence_out_of_range');
  assert.equal(engine.observe({modality:'vision',sensorId:'cam',value:1}).error,'unit_required');
  assert.equal(engine.observe({modality:'vision',sensorId:'cam',value:1,unit:'x',sampleRateHz:0}).error,'sample_rate_invalid');
});
test('fusion includes fresh channels and excludes stale channels', () => {
  const {engine,advance} = make();
  engine.observe({modality:'temperature',sensorId:'temp.skin',value:32,unit:'degC',source:'simulation'});
  engine.observe({modality:'touch',sensorId:'skin.pressure',value:12,unit:'kPa',source:'simulation'});
  advance(6000);
  const f = engine.fuse();
  assert.deepEqual(f.availableModalities, []);
  assert.ok(f.unavailableModalities.includes('temperature'));
  assert.equal(engine.getState().channels.temperature.status,'stale');
});
test('permission transitions are explicit and evented', () => {
  const {engine} = make();
  assert.equal(engine.setPermission('camera','granted').ok,true);
  assert.equal(engine.getState().permissions.camera,'granted');
  assert.equal(engine.setPermission('microphone','granted').ok,true);
  assert.equal(engine.setPermission('camera','connected').error,'permission_status_invalid');
});

test('browser and hardware observations require explicit consent', () => {
  const {engine} = make();
  const browser = {modality:'vision',sensorId:'camera.front',value:{objects:1},unit:'normalized_feature',source:'browser'};
  assert.equal(engine.observe(browser).error, 'explicit_consent_required');
  assert.equal(engine.observe({...browser,consent:'denied'}).error, 'consent_not_active');
  assert.equal(engine.observe({...browser,consent:'revoked'}).error, 'consent_not_active');
  assert.equal(engine.observe({...browser,consent:'granted'}).error, 'browser_permission_not_granted');
  engine.setPermission('camera','granted');
  assert.equal(engine.observe({...browser,consent:'granted'}).ok, true);
  const hardware = {...browser,source:'hardware',consent:'not_applicable'};
  assert.equal(engine.observe(hardware).error, 'explicit_consent_required');
  assert.equal(engine.observe({...hardware,consent:'granted'}).ok, true);
});

test('revoking browser permission clears retained observations and blocks new capture', () => {
  const {engine} = make();
  engine.setPermission('camera','granted');
  const input = {modality:'vision',sensorId:'camera.front',value:{objects:1},unit:'normalized_feature',source:'browser',consent:'granted'};
  assert.equal(engine.observe(input).ok, true);
  assert.equal(engine.getObservations().length, 1);
  assert.equal(engine.setPermission('camera','revoked').ok, true);
  assert.equal(engine.getObservations().length, 0);
  assert.equal(engine.getState().channels.vision.latest, null);
  assert.equal(engine.getState().channels.vision.status, 'revoked');
  assert.equal(engine.observe(input).error, 'browser_permission_not_granted');
});

test('invalid consent states are rejected for every observation source', () => {
  const {engine} = make();
  const input = {modality:'vision',sensorId:'camera.front',value:{objects:1},unit:'normalized_feature',source:'emulation',consent:'maybe'};
  assert.equal(engine.observe(input).error, 'consent_status_invalid');
});

test('event and observation histories remain bounded', () => {
  const {engine} = make();
  for (let i=0;i<600;i++) engine.observe({modality:'vision',sensorId:'camera.front',value:{i},unit:'normalized_feature'});
  assert.equal(engine.getEvents().length,512);
  assert.equal(engine.getObservations(999).length,200);
  assert.equal(engine.getObservations(0).length,0);
});
test('rejects oversized observation payloads', () => {
  const {engine} = make();
  assert.equal(engine.observe({modality:'vision',sensorId:'camera.front',value:{text:'x'.repeat(9000)},unit:'normalized_feature'}).error,'observation_too_large');
});
test('event cursors return strictly later sequence values', () => {
  const {engine} = make();
  for (let i=0;i<4;i++) engine.observe({modality:'hearing',sensorId:'mic.front',value:{rms:i},unit:'normalized_feature'});
  const events = engine.getEvents(2);
  assert.ok(events.length > 0);
  assert.ok(events.every(e => e.sequence > 2));
});
