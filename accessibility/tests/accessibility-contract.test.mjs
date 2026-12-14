import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../dashboard-primitives.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../tokens.css', import.meta.url), 'utf8');
const guide = await readFile(new URL('../README.md', import.meta.url), 'utf8');

test('document declares language, viewport, title, landmarks, and one primary heading', () => {
  assert.match(html, /<html lang="en">/);
  assert.match(html, /name="viewport"/);
  assert.match(html, /<title>[^<]+<\/title>/);
  assert.match(html, /<main\b/);
  assert.match(html, /<nav aria-label="Primary">/);
  assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
});

test('skip link targets the main landmark', () => {
  assert.match(html, /class="a11y-skip-link" href="#main"/);
  assert.match(html, /<main id="main"/);
});

test('dynamic alert has a polite live announcement and readable severity text', () => {
  assert.match(html, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(html, /<td>Warning<\/td>/);
});

test('data table has caption and scoped headers', () => {
  assert.match(html, /<caption>Recent device events<\/caption>/);
  assert.match(html, /<th scope="col">Device<\/th>/);
  assert.match(html, /<th scope="row">North field sensor<\/th>/);
});

test('focus, reduced-motion, forced-colors, and reflow accommodations exist', () => {
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /forced-colors: active/);
  assert.match(css, /max-width: 40rem/);
});

test('voice is opt-in and includes a stop control and unsupported-browser fallback', () => {
  assert.match(html, /id="speak"/);
  assert.match(html, /id="stop-speech"/);
  assert.match(html, /Speech output is not supported/);
  assert.doesNotMatch(html, /getUserMedia|SpeechRecognition|webkitSpeechRecognition/);
});

test('guidance documents WCAG AA scope and manual assistive-technology testing', () => {
  assert.match(guide, /WCAG 2\.2 Level AA/);
  assert.match(guide, /screen reader/i);
  assert.match(guide, /No analytics, telemetry/);
});
