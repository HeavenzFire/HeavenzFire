'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, 'Selene-World.html'), 'utf8');

test('Selene world is a standalone local-first browser artifact', () => {
  assert.match(html, /<canvas id="world"/);
  assert.match(html, /getContext\('2d'/);
  assert.doesNotMatch(html, /https?:\/\/|<script\s+src=/i);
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
