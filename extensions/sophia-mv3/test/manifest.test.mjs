import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', root), 'utf8'));
const html = await readFile(new URL('sidepanel.html', root), 'utf8');
const worker = await readFile(new URL('service-worker.mjs', root), 'utf8');

test('MV3 manifest wires the module service worker and side panel', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.background, { service_worker: 'service-worker.mjs', type: 'module' });
  assert.equal(manifest.side_panel.default_path, 'sidepanel.html');
  assert.ok(manifest.permissions.includes('sidePanel'));
});

test('extension is local-only by default with no content-script injection', () => {
  assert.deepEqual(manifest.host_permissions, ['http://127.0.0.1:11434/*']);
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.match(manifest.content_security_policy.extension_pages, /script-src 'self'/);
  assert.doesNotMatch(manifest.content_security_policy.extension_pages, /unsafe-eval|https:/);
  assert.doesNotMatch(worker, /https?:\/\/(?!127\.0\.0\.1)/);
});

test('side panel loads only packaged local assets and exposes an accessible transcript', () => {
  assert.match(html, /sidepanel\.css/);
  assert.match(html, /sidepanel\.mjs/);
  assert.match(html, /aria-live="polite"/);
  assert.doesNotMatch(html, /<script[^>]+src=["']https?:/i);
});
