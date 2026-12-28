'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { credentialFingerprint, credentialHash } = require('./mcp-credential.cjs');

const ENTRY = path.join(__dirname, 'heavenzfire-mcp.cjs');
const TOKEN = 'mcp-test-token-' + 'x'.repeat(48);

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', error => error ? reject(error) : resolve()));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function startServer(t, enableShell = false, branch = 'hf-mcp-test', browserPort, extraEnv = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-root-'));
  const init = spawnSync('git', ['init', '-b', branch, root], { encoding: 'utf8', windowsHide: true });
  if (init.error || init.status !== 0) throw new Error('Git fixture init failed: ' + String(init.stderr || init.error));
  const port = await freePort();
  const child = spawn(process.execPath, [ENTRY], {
    env: { ...process.env, HF_MCP_HOST: '127.0.0.1', HF_MCP_PORT: String(port), HF_MCP_TOKEN: TOKEN, HF_MCP_ROOT: root, HF_MCP_ENABLE_SHELL: enableShell ? '1' : '0', ...(browserPort ? { HF_BROWSER_PORT: String(browserPort) } : {}), ...extraEnv },
    stdio: 'ignore'
  });
  const base = 'http://127.0.0.1:' + port;
  let ready = false;
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) throw new Error('MCP server exited before becoming ready');
    try {
      const response = await fetch(base + '/health');
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  if (!ready) {
    child.kill();
    throw new Error('MCP server startup timed out');
  }
  t.after(async () => {
    child.kill();
    await fs.rm(root, { recursive: true, force: true });
  });
  return { root, base, branch };
}

async function rpc(base, method, params = {}, token = TOKEN) {
  return fetch(base + '/mcp', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  });
}

test('MCP health endpoint does not disclose the authorized filesystem root', async t => {
  const { base, root } = await startServer(t);
  const response = await fetch(base + '/health');
  const health = await response.json();
  assert.equal(health.ok, true);
  assert.equal(health.service, 'heavenzfire-mcp');
  assert.equal(Object.hasOwn(health, 'root'), false);
  assert.equal(JSON.stringify(health).includes(root), false);
  assert.deepEqual(Object.keys(health).sort(), [
    'credential', 'host', 'listener', 'ok', 'port', 'protocol', 'service',
    'uptimeSeconds', 'version', 'watchdog'
  ]);
  assert.deepEqual(health.credential, {
    configured: true,
    fingerprint: credentialFingerprint(TOKEN)
  });
  assert.deepEqual(health.watchdog, { status: 'unavailable' });
  assert.equal(health.host, '127.0.0.1');
  assert.equal(health.port, Number(new URL(base).port));
  assert.equal(health.listener, true);
  assert.equal(typeof health.version, 'string');
  assert.equal(health.uptimeSeconds >= 0, true);
});

test('MCP verifier-only startup rejects the revoked bearer and accepts the explicitly replaced owner key', async t => {
  const replacement = 'replacement-owner-token-' + 'r'.repeat(48);
  const { base } = await startServer(t, false, 'hf-mcp-revocation-test', undefined, {
    HF_MCP_TOKEN: '',
    HF_MCP_TOKEN_HASH: credentialHash(replacement)
  });
  assert.equal((await rpc(base, 'tools/list', {}, TOKEN)).status, 401);
  assert.equal((await rpc(base, 'tools/list', {}, replacement)).status, 200);
  const health = await (await fetch(base + '/health')).json();
  assert.equal(health.credential.fingerprint, credentialFingerprint(replacement));
});

test('MCP starts successfully after pruning expired OAuth access tokens and keeps valid entries', async t => {
  const stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-oauth-'));
  const stateFile = path.join(stateDir, 'oauth-state.json');
  const now = Date.now();
  await fs.writeFile(stateFile, JSON.stringify({
    accessTokens: [
      { client: 'expired-fixture', expiresAt: now - 1000 },
      { client: 'live-fixture', expiresAt: now + 60000 }
    ],
    unrelated: 'preserved'
  }));
  t.after(() => fs.rm(stateDir, { recursive: true, force: true }));
  const { base } = await startServer(t, false, 'hf-mcp-oauth-test', undefined, {
    HF_MCP_OAUTH_STATE_FILE: stateFile
  });
  assert.equal((await fetch(base + '/health')).status, 200);
  const state = JSON.parse(await fs.readFile(stateFile, 'utf8'));
  assert.deepEqual(state.accessTokens.map(entry => entry.client), ['live-fixture']);
  assert.equal(state.unrelated, 'preserved');
});

test('MCP status tool does not disclose the authorized filesystem root', async t => {
  const { base, root } = await startServer(t);
  const response = await rpc(base, 'tools/call', { name: 'heavenzfire_status', arguments: {} });
  const payload = await response.json();
  assert.equal(payload.result.structuredContent.mcp, 'online');
  assert.equal(Object.hasOwn(payload.result.structuredContent, 'root'), false);
  assert.equal(JSON.stringify(payload).includes(root), false);
});

test('MCP endpoint requires bearer authentication and lists bounded tools', async t => {
  const { base } = await startServer(t);
  const denied = await rpc(base, 'tools/list', {}, 'wrong-token');
  assert.equal(denied.status, 401);
  const allowed = await rpc(base, 'tools/list');
  assert.equal(allowed.status, 200);
  const payload = await allowed.json();
  assert.deepEqual(payload.result.tools.map(tool => tool.name), [
    'heavenzfire_status', 'list_files', 'list_directory', 'get_file_info',
    'find_largest_files', 'search_files', 'create_directory', 'read_file',
    'write_file', 'run_command', 'browser_create_session', 'browser_list_sessions',
    'browser_close_session', 'browser_navigate', 'browser_click', 'browser_fill',
    'browser_press', 'browser_scroll', 'browser_back', 'browser_forward',
    'browser_reload', 'browser_snapshot', 'browser_screenshot'
  ]);
});

test('MCP file operations stay inside the authorized root and preserve UTF-8', async t => {
  const { base, root } = await startServer(t);
  const content = 'HeavenzFire — safe file write 🧪';
  const written = await rpc(base, 'tools/call', { name: 'write_file', arguments: { path: 'notes/test.txt', content } });
  const writeResult = (await written.json()).result.structuredContent;
  assert.equal(writeResult.written, true);
  assert.equal(writeResult.branch, 'hf-mcp-test');
  assert.equal(await fs.readFile(path.join(root, 'notes', 'test.txt'), 'utf8'), content);

  const read = await rpc(base, 'tools/call', { name: 'read_file', arguments: { path: 'notes/test.txt' } });
  assert.equal((await read.json()).result.structuredContent.content, content);

  const traversal = await rpc(base, 'tools/call', { name: 'write_file', arguments: { path: '../outside.txt', content: 'nope' } });
  assert.equal((await traversal.json()).result.isError, true);
});

test('MCP write refuses symlinked parents before creating anything outside the root', async t => {
  const { base, root } = await startServer(t);
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-outside-'));
  t.after(() => fs.rm(outside, { recursive: true, force: true }));
  try {
    await fs.symlink(outside, path.join(root, 'escape'), 'dir');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) return t.skip('Directory symlinks are unavailable on this runner');
    throw error;
  }
  const response = await rpc(base, 'tools/call', {
    name: 'write_file',
    arguments: { path: 'escape/created-by-attack/pwned.txt', content: 'must not exist' }
  });
  assert.equal((await response.json()).result.isError, true);
  await assert.rejects(fs.access(path.join(outside, 'created-by-attack')));
});

test('MCP PowerShell execution is disabled unless explicitly enabled by the local launcher', async t => {
  const { base } = await startServer(t);
  const response = await rpc(base, 'tools/call', {
    name: 'run_command',
    arguments: { command: 'Get-Location' }
  });
  const payload = await response.json();
  assert.equal(payload.result.isError, true);
  assert.match(payload.result.content[0].text, /shell_disabled_enable_with_local_launcher_switch/);
});

test('desktop file tools list, inspect, search, and find largest files within bounds', async t => {
  const { base, root } = await startServer(t);
  await fs.mkdir(path.join(root, 'reports', 'nested'), { recursive: true });
  await fs.writeFile(path.join(root, 'reports', 'small.txt'), 'small');
  await fs.writeFile(path.join(root, 'reports', 'nested', 'largest.txt'), 'L'.repeat(4096));

  const listing = await rpc(base, 'tools/call', {
    name: 'list_directory',
    arguments: { path: 'reports' }
  });
  const entries = (await listing.json()).result.structuredContent;
  assert.ok(entries.some(entry => entry.name === 'nested' && entry.type === 'directory'));
  assert.ok(entries.some(entry => entry.name === 'small.txt' && entry.size === 5));

  const info = await rpc(base, 'tools/call', {
    name: 'get_file_info',
    arguments: { path: 'reports/nested/largest.txt' }
  });
  const metadata = (await info.json()).result.structuredContent;
  assert.equal(metadata.isFile, true);
  assert.equal(metadata.size, 4096);

  const search = await rpc(base, 'tools/call', {
    name: 'search_files',
    arguments: { path: 'reports', query: 'largest', limit: 10 }
  });
  assert.equal((await search.json()).result.structuredContent[0].path, 'reports/nested/largest.txt');

  const largest = await rpc(base, 'tools/call', {
    name: 'find_largest_files',
    arguments: { path: 'reports', limit: 5 }
  });
  assert.equal((await largest.json()).result.structuredContent[0].size, 4096);

  const created = await rpc(base, 'tools/call', {
    name: 'create_directory',
    arguments: { path: 'reports/new-folder' }
  });
  const createdResult = (await created.json()).result.structuredContent;
  assert.equal(createdResult.created, true);
  assert.equal(createdResult.branch, 'hf-mcp-test');
  assert.equal((await fs.stat(path.join(root, 'reports', 'new-folder'))).isDirectory(), true);
});

test('desktop file tools refuse credential, Git metadata, and hard-linked file paths', async t => {
  const { base, root } = await startServer(t);
  await fs.writeFile(path.join(root, '.env'), 'fixture-secret');
  await fs.writeFile(path.join(root, 'approval-private.pem'), 'fixture-private-key');

  const secretRead = await rpc(base, 'tools/call', {
    name: 'read_file',
    arguments: { path: '.env' }
  });
  assert.match((await secretRead.json()).result.content[0].text, /credential_or_secret_file_access_denied/);

  const privateKeyWrite = await rpc(base, 'tools/call', {
    name: 'write_file',
    arguments: { path: 'approval-private.pem', content: 'must not overwrite' }
  });
  assert.match((await privateKeyWrite.json()).result.content[0].text, /credential_or_secret_file_access_denied/);

  const gitRead = await rpc(base, 'tools/call', {
    name: 'read_file',
    arguments: { path: '.git/config' }
  });
  assert.match((await gitRead.json()).result.content[0].text, /git_metadata_access_denied/);

  const original = path.join(root, 'linked-source.txt');
  const alias = path.join(root, 'linked-alias.txt');
  await fs.writeFile(original, 'linked fixture');
  try { await fs.link(original, alias); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP', 'EMLINK'].includes(error.code)) return t.skip('Hard links are unavailable on this runner');
    throw error;
  }
  const linkedRead = await rpc(base, 'tools/call', {
    name: 'read_file',
    arguments: { path: 'linked-alias.txt' }
  });
  assert.match((await linkedRead.json()).result.content[0].text, /hardlinked/);
});

test('file mutation tools are refused on main and master branches', async t => {
  for (const branch of ['main', 'master']) {
    const { base, root } = await startServer(t, false, branch);
    const write = await rpc(base, 'tools/call', {
      name: 'write_file',
      arguments: { path: 'blocked.txt', content: 'must not write' }
    });
    assert.match((await write.json()).result.content[0].text, /write_blocked_on_main_branch/);

    const mkdir = await rpc(base, 'tools/call', {
      name: 'create_directory',
      arguments: { path: 'blocked-directory' }
    });
    assert.match((await mkdir.json()).result.content[0].text, /write_blocked_on_main_branch/);
    await assert.rejects(fs.access(path.join(root, 'blocked.txt')));
    await assert.rejects(fs.access(path.join(root, 'blocked-directory')));
  }
});

test('MCP writes are refused on main and master branches', async t => {
  for (const branch of ['main', 'master']) {
    const { base } = await startServer(t, false, branch);
    const response = await rpc(base, 'tools/call', {
      name: 'write_file',
      arguments: { path: 'notes/blocked.txt', content: 'must not write' }
    });
    const payload = await response.json();
    assert.equal(payload.result.isError, true);
    assert.match(payload.result.content[0].text, /write_blocked_on_main_branch/);
  }
});

test('MCP refuses credential, private-key, and Git metadata file paths', async t => {
  const { base, root } = await startServer(t);
  await fs.writeFile(path.join(root, 'approval-private.pem'), 'fixture-private-key');
  const privateRead = await rpc(base, 'tools/call', {
    name: 'read_file',
    arguments: { path: 'approval-private.pem' }
  });
  assert.match((await privateRead.json()).result.content[0].text, /credential_or_secret_file_access_denied/);
  for (const file of ['.env', 'api-token.txt', '.git/config']) {
    const response = await rpc(base, 'tools/call', {
      name: 'write_file',
      arguments: { path: file, content: 'fixture' }
    });
    assert.equal((await response.json()).result.isError, true);
  }
});

test('MCP exposes bounded browser tools and routes them only to the verified local Browser Platform', async t => {
  const sessions = [{ id: 'fixture-session', mode: 'local', url: 'about:blank', title: 'Fixture' }];
  const browser = http.createServer(async (req, res) => {
    const send = (status, value) => {
      const bytes = Buffer.from(JSON.stringify(value));
      res.writeHead(status, { 'content-type': 'application/json', 'content-length': bytes.length });
      res.end(bytes);
    };
    if (req.method === 'GET' && req.url === '/health') {
      return send(200, { ok: true, service: 'heavenzfire-browser-platform', mode: 'local' });
    }
    if (req.method === 'POST' && req.url === '/v1/sessions') {
      return send(201, { session: sessions[0] });
    }
    if (req.method === 'GET' && req.url === '/v1/sessions') {
      return send(200, { sessions });
    }
    if (req.method === 'DELETE' && req.url === '/v1/sessions/fixture-session') {
      return send(200, { closed: true, id: 'fixture-session' });
    }
    if (req.method === 'POST' && req.url === '/v1/sessions/fixture-session/actions') {
      let raw = '';
      for await (const chunk of req) raw += chunk.toString('utf8');
      const action = JSON.parse(raw);
      if (action.type === 'screenshot') {
        return send(200, { result: { mimeType: 'image/jpeg', base64: 'ZmFrZQ==', url: 'http://127.0.0.1:18889/', title: 'Fixture' } });
      }
      return send(200, { result: { accepted: true, action } });
    }
    return send(404, { error: 'not_found' });
  });
  const port = await freePort();
  await new Promise((resolve, reject) => {
    browser.once('error', reject);
    browser.listen(port, '127.0.0.1', resolve);
  });
  t.after(() => new Promise(resolve => browser.close(resolve)));
  const { base } = await startServer(t, false, 'hf-mcp-browser-test', port);

  const listed = await (await rpc(base, 'tools/list')).json();
  const names = listed.result.tools.map(tool => tool.name);
  for (const name of [
    'browser_create_session', 'browser_list_sessions', 'browser_close_session',
    'browser_navigate', 'browser_click', 'browser_fill', 'browser_press',
    'browser_scroll', 'browser_back', 'browser_forward', 'browser_reload',
    'browser_snapshot', 'browser_screenshot'
  ]) assert.ok(names.includes(name), name);
  assert.equal(listed.result.tools.find(tool => tool.name === 'browser_create_session').inputSchema.required[0], 'allowedOrigins');

  const created = await rpc(base, 'tools/call', {
    name: 'browser_create_session',
    arguments: { allowedOrigins: ['https://example.com'], startUrl: 'https://example.com' }
  });
  assert.equal((await created.json()).result.structuredContent.id, 'fixture-session');

  const navigated = await rpc(base, 'tools/call', {
    name: 'browser_navigate',
    arguments: { sessionId: 'fixture-session', url: 'https://example.com/' }
  });
  assert.equal((await navigated.json()).result.structuredContent.accepted, true);

  const screenshot = await rpc(base, 'tools/call', {
    name: 'browser_screenshot',
    arguments: { sessionId: 'fixture-session' }
  });
  const imagePayload = await screenshot.json();
  assert.equal(imagePayload.result.content[0].type, 'image');
  assert.equal(imagePayload.result.content[0].mimeType, 'image/jpeg');
  assert.equal(imagePayload.result.structuredContent.title, 'Fixture');

  const closed = await rpc(base, 'tools/call', {
    name: 'browser_close_session',
    arguments: { sessionId: 'fixture-session' }
  });
  assert.equal((await closed.json()).result.structuredContent.closed, true);
});
