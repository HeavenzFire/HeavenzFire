'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('avatar UI labels vision as geometric-only and semantically abstaining', () => {
  const html = fs.readFileSync(path.join(__dirname, 'HeavenzFire-DigitalBrain.html'), 'utf8');
  assert.match(html, /visionDecision:'ABSTAIN'/);
  assert.match(html, /avatar\.visionDecision='ABSTAIN'/);
  assert.match(html, /semantics ABSTAIN \(geometry only\)/);
  assert.match(html, /identity, emotion, intent, and scene understanding are unsupported/);
  assert.match(html, /api\/body\/perception/);
  assert.match(html, /semanticDecision:'ABSTAIN'/);
});
