'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, 'Selene-World.html'), 'utf8');
const server = fs.readFileSync(path.join(__dirname, 'HeavenzFire-DigitalBrain-Server.cjs'), 'utf8');

test('Selene world is local-first and loads no remote scripts', () => {
  assert.match(html, /<canvas id="world"/);
  assert.match(html, /getContext\('2d'/);
  assert.doesNotMatch(html, /<script\s+src=/i);
  assert.doesNotMatch(html, /https?:\/\/(?!127\.0\.0\.1:8797)/i);
});

test('field controls expose oscillation, phase, amplitude, and interference', () => {
  for (const id of ['frequency', 'phase', 'amplitude', 'interference']) assert.match(html, new RegExp('id="' + id + '"'));
  assert.match(html, /phase coherence/i);
  assert.match(html, /relative intensity/i);
});

test('portal is explicitly represented as a visual simulation', () => {
  assert.match(html, /VISUAL SIMULATION/);
  assert.match(html, /phase-interference portal field/);
  assert.match(html, /portalTarget/);
});

test('renderer has pause, reset, resize, pointer, and reduced-motion handling', () => {
  for (const token of ['PAUSE FIELD', 'RESUME FIELD', 'FIELD PARAMETERS RESTORED', 'pointermove', "addEventListener('resize'", 'prefers-reduced-motion']) {
    assert.ok(html.includes(token.replaceAll('\\\\', '\\')), 'missing ' + token);
  }
});

test('living world exposes four navigable environments', () => {
  for (const scene of ['liminal', 'observatory', 'gyroid', 'garden']) {
    assert.match(html, new RegExp('data-scene="' + scene + '"'));
    assert.match(html, new RegExp(scene + ':\\{name:'));
  }
  assert.match(html, /function enterScene\(/);
  assert.match(html, /TRAVERSE THE LIVING WORLD/);
});

test('world state and bounded journey journal persist locally', () => {
  assert.match(html, /selene\.living-world\.state\.v1/);
  assert.match(html, /selene\.living-world\.journal\.v1/);
  assert.match(html, /function restoreWorld\(/);
  assert.match(html, /function saveWorld\(/);
  assert.match(html, /events\.slice\(-60\)/);
  assert.match(html, /CLEAR LOCAL JOURNAL/);
});

test('keyboard navigation is available for scene travel and pause', () => {
  assert.match(html, /document\.addEventListener\('keydown'/);
  assert.match(html, /enterScene\(scenes\[Number\(event\.key\)-1\]\)/);
  assert.match(html, /event\.key\.toLowerCase\(\)==='p'/);
});

test('Digital Brain bridge is opt-in and restricted to the local loopback origin', () => {
  assert.match(html, /id="brainConnect"/);
  assert.match(html, /id="brainDisconnect"/);
  assert.match(html, /function isLoopbackOrigin\(\)/);
  assert.match(html, /location\.hostname==='127\.0\.0\.1'\|\|location\.hostname==='localhost'/);
  assert.match(html, /location\.port==='8797'/);
  assert.match(html, /CONNECT LOCAL BRAIN/);
});

test('bridge validates Avatar Body schema before publishing observations', () => {
  assert.match(html, /heavenzfire\.avatar-body\.v1/);
  assert.match(html, /fetch\(path/);
  assert.match(html, /\/api\/body\/state/);
  assert.match(html, /\/api\/body\/perception/);
  assert.match(html, /sensorId:'selene\.living-world'/);
  assert.match(html, /type:'system'/);
  assert.match(html, /physicalMeasurement:false/);
});

test('world travel, field adjustments, and threshold toggles publish only after opt-in', () => {
  assert.match(html, /if\(!brainConnected\|\|brainBusy\)return/);
  assert.match(html, /publishWorldObservation\('scene-entered'\)/);
  assert.match(html, /publishWorldObservation\('parameter-adjusted'\)/);
  assert.match(html, /publishWorldObservation\('threshold-toggled'\)/);
  assert.match(html, /function disconnectBrain\(/);
});

test('Digital Brain serves Selene from the same loopback origin used by the bridge', () => {
  assert.match(server, /req\.url==='\/selene'\|\|req\.url==='\/selene\/'/);
  assert.match(server, /path\.join\(ROOT,'Selene-World\.html'\)/);
  assert.match(html, /location\.port==='8797'/);
});
