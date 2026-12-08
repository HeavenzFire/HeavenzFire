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
  for (const token of ['PAUSE FIELD', 'RESUME FIELD', 'FIELD PARAMETERS RESTORED', 'pointermove', 'addEventListener\\(\\x27resize\\x27', 'prefers-reduced-motion']) {
    assert.ok(html.includes(token.replaceAll('\\\\', '\\')), 'missing ' + token);
  }
});
