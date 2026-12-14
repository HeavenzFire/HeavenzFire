import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../store/index.html', import.meta.url), 'utf8');
const js = await readFile(new URL('../store/store.mjs', import.meta.url), 'utf8');

test('store Content Security Policy denies outbound connections and form posts', () => {
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /form-action 'none'/);
});

test('store loads only a same-origin script and stylesheet', () => {
  assert.match(html, /href="\.\/store\.css"/);
  assert.match(html, /src="\.\/store\.mjs"/);
  assert.doesNotMatch(html, /<script[^>]+src="https?:/i);
  assert.doesNotMatch(html, /<link[^>]+href="https?:/i);
});

test('store has no HTML form or submit control', () => {
  assert.doesNotMatch(html, /<form\b/i);
  assert.doesNotMatch(html, /type="submit"/i);
});

test('store does not use network, analytics, or persistent browser storage APIs', () => {
  assert.doesNotMatch(js, /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB/i);
});

test('store renders offer text through safe text nodes, not HTML injection', () => {
  assert.match(js, /\.textContent\s*=/);
  assert.doesNotMatch(js, /\.innerHTML\s*=/);
});

test('quote export is explicitly local and never initiates a payment', () => {
  assert.match(js, /DRAFT_NOT_SENT/);
  assert.match(js, /transmitted:false/);
  assert.match(js, /paymentSessionCreated:false/);
  assert.match(js, /chargeAttempted:false/);
  assert.doesNotMatch(js, /stripe|paypal|checkout\.com|adyen/i);
});

test('store quote quantities are capped at the pricing engine limit', () => {
  assert.match(js, /current>=99/);
});


test('meta CSP does not pretend to enforce frame-ancestors', async () => {
  const policy = await readFile(new URL('../store/SECURITY-HEADERS.md', import.meta.url), 'utf8');
  const metaCsp = html.match(/<meta http-equiv="Content-Security-Policy"[^>]+>/i)?.[0] ?? '';
  assert.doesNotMatch(metaCsp, /frame-ancestors/);
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(policy, /HTTP response header/i);
});
