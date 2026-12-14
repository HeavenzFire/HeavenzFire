'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('UnifiedField/QuantumLab/HeavenzFire-DigitalBrain.html', 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  .filter(match => match[2].trim() && !/type\s*=\s*["']application\//i.test(match[1]));

test('Digital Brain inline browser scripts parse without executing browser code', () => {
  assert.ok(scripts.length > 0, 'expected at least one inline script');
  for (let i = 0; i < scripts.length; i += 1) {
    assert.doesNotThrow(() => new vm.Script(scripts[i][2], { filename: 'HeavenzFire-DigitalBrain.inline-' + i + '.js' }));
  }
});

test('local voice controls and consent flow are present in the dashboard', () => {
  assert.match(html, /id=["']localVoiceRecord["']/);
  assert.match(html, /\/api\/voice\/consent\/challenge/);
  assert.match(html, /\/api\/voice\/consent\/authorize/);
  assert.match(html, /X-HF-Voice-Consent/);
  assert.match(html, /resampleMono/);
  assert.match(html, /Browser speech input disabled/);
  assert.doesNotMatch(html, /SpeechRecognition|speechSynthesis/);
  assert.match(html, /browser\/cloud speech fallback is disabled/);
  assert.match(html, /localVoice\.token=null/);
  assert.match(html, /localVoice\.stream\.getTracks\(\)\.forEach/);
  assert.match(html, /ctx\.close\(\)/);
  assert.doesNotMatch(html, /127\\.0\\.0\\.1:8788/);
});
