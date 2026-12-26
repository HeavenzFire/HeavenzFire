'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = __dirname;
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8').replace(/^\uFEFF/, ''));

test('Manifest V3 registers the DevTools panel and extension service worker', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.devtools_page, 'devtools.html');
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.ok(manifest.permissions.includes('activeTab'));
  assert.ok(manifest.permissions.includes('scripting'));
  assert.ok(manifest.key, 'a stable public extension key must pin the extension origin');
  const digest = crypto.createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest().subarray(0, 16);
  const extensionId = [...digest].map(byte => String.fromCharCode(97 + (byte >> 4), 97 + (byte & 15))).join('');
  assert.equal(extensionId, 'kdibjialfkpgkikfipippbapjllenfik');
});

test('Extension permissions remain scoped to the active tab and loopback services', () => {
  assert.ok(!manifest.host_permissions.some(pattern =>
    pattern === '<all_urls>' || pattern.includes('://*/*')));
  assert.ok(manifest.host_permissions.includes('http://127.0.0.1:18795/*'));
  assert.ok(manifest.host_permissions.every(pattern =>
    /^http:\/\/127\.0\.0\.1:\d+\/\*$/.test(pattern)
  ), 'host permissions must remain loopback-only');
});

test('DevTools UI and worker files exist and pass JavaScript syntax checks', () => {
  for (const file of ['devtools.html', 'devtools.js', 'panel.html', 'panel.css', 'panel.js', 'background.js']) {
    assert.ok(fs.existsSync(path.join(root, file)), file + ' must exist');
  }
  for (const file of ['devtools.js', 'panel.js', 'background.js']) {
    const result = spawnSync(process.execPath, ['--check', path.join(root, file)], { encoding: 'utf8' });
    assert.equal(result.status, 0, file + ' syntax check failed: ' + result.stderr);
  }
});

test('Network observer does not read request headers or response bodies', () => {
  const source = fs.readFileSync(path.join(root, 'panel.js'), 'utf8');
  assert.match(source, /onRequestFinished/);
  assert.match(source, /safeUrl\(request\.request\.url\)/);
  assert.doesNotMatch(source, /request\.getContent|request\.request\.headers|request\.response\.headers/);
});

test('Background service worker limits page-worker inspection to the active-tab API', () => {
  const source = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
  assert.match(source, /chrome\.scripting\.executeScript/);
  assert.match(source, /world:\s*'MAIN'/);
  assert.match(source, /navigator\.serviceWorker\.getRegistrations/);
  assert.match(source, /HF_DEVTOOLS_PUBLISH_SNAPSHOT/);
  assert.match(source, /HF_DEVTOOLS_RUNTIME_STATUS/);
  assert.match(source, /chrome\.runtime\.getManifest\(\)/);
  const panel = fs.readFileSync(path.join(root, 'panel.js'), 'utf8');
  assert.match(panel, /share-snapshot/);
  assert.match(panel, /share-source/);
  assert.match(panel, /HF_DEVTOOLS_RUNTIME_STATUS/);
  assert.match(panel, /refresh-runtime/);
  const panelHtml = fs.readFileSync(path.join(root, 'panel.html'), 'utf8');
  assert.match(panelHtml, /HeavenzFire extension service worker/);
  assert.match(panelHtml, /runtime-status/);
  assert.match(panel, /window\.confirm/);
  assert.match(panelHtml, /webkitdirectory/);
  assert.match(panel, /choose-workspace/);
  assert.match(panel, /choose-overrides/);
  assert.match(panel, /clear-folders/);
  const devtoolsPage = fs.readFileSync(path.join(root, 'devtools.js'), 'utf8');
  assert.match(devtoolsPage, /__HEAVENZFIRE_DEVTOOLS_PANEL_REGISTERED__/);
  const serverPath = fs.existsSync(path.join(root, 'devtools-snapshot-server.cjs'))
    ? path.join(root, 'devtools-snapshot-server.cjs')
    : path.join(root, '..', 'devtools-snapshot-server.cjs');
  const server = fs.readFileSync(serverPath, 'utf8');
  assert.match(server, /\/api\/devtools\/snapshot/);
  assert.match(server, /EXTENSION_ORIGIN/);
  assert.match(server, /127\.0\.0\.1/);
  assert.match(source, /127\.0\.0\.1:18795\/health/);
  assert.match(source, /127\.0\.0\.1:18995\/health/);
  assert.match(source, /127\.0\.0\.1:18995\/api\/devtools\/snapshot/);
  assert.doesNotMatch(source, /https:\/\//);
});

test('HeavenzFire Work requires per-action approval and executes only numbered tab targets', () => {
  const panel = fs.readFileSync(path.join(root, 'panel.js'), 'utf8');
  const panelHtml = fs.readFileSync(path.join(root, 'panel.html'), 'utf8');
  const server = fs.readFileSync(path.join(root, 'devtools-snapshot-server.cjs'), 'utf8');
  const mcp = fs.readFileSync(path.join(root, '..', 'PeerLink', 'heavenzfire-mcp.cjs'), 'utf8');

  for (const id of ['enable-work', 'disable-work', 'work-approval', 'approve-work', 'reject-work', 'work-result']) {
    assert.match(panelHtml, new RegExp('id="' + id + '"'));
  }
  for (const route of ['/api/work/session', '/api/work/session/heartbeat', '/api/work/pending', '/api/work/approve', '/api/work/next', '/api/work/result']) {
    assert.ok(server.includes(route), 'server route missing: ' + route);
  }
  assert.match(server, /item\.status === 'approved'/);
  assert.match(server, /work_selector_must_be_a_numbered_target/);
  assert.match(server, /\['queued', 'approved', 'executing'\]/);
  assert.match(panel, /hf:\(0\|\[1-9\]\[0-9\]\{0,2\}\)/);
  assert.match(panel, /tag !== 'button' \|\| type !== 'button'/);
  assert.match(panel, /Buttons inside forms are blocked/);
  assert.match(panel, /Only enabled, non-sensitive text inputs can be filled/);
  assert.match(panel, /decideWorkApproval\(true\)/);
  assert.match(panel, /decideWorkApproval\(false\)/);
  assert.match(panel, /with this exact text/);
  assert.match(panel, /workTargets = Array\.isArray\(result\.interactiveElements\)/);
  assert.match(panel, /a\.value\.length > 2000/);
  assert.match(mcp, /browser_work_request/);
  assert.doesNotMatch(mcp, /replace_resource/);
});
