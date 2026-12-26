'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');

const ENTRY = path.join(__dirname, 'heavenzfire-mcp.cjs');
const TOKEN = 'mcp-test-token-' + 'x'.repeat(48);

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', error => error ? reject(error) : resolve()));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function startServer(t, enableShell = false, branch = 'hf-mcp-test', browserPort = 18889) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-root-'));
  const port = await freePort();
  const init = spawnSync('git', ['init', '-b', branch, root], { encoding: 'utf8' });
  if (init.error || init.status !== 0) throw new Error('Git test fixture initialization failed: ' + String(init.stderr || init.error));
  const child = spawn(process.execPath, [ENTRY], {
    env: { ...process.env, HF_MCP_HOST: '127.0.0.1', HF_MCP_PORT: String(port), HF_MCP_TOKEN: TOKEN, HF_MCP_ROOT: root, HF_MCP_ENABLE_SHELL: enableShell ? '1' : '0', HF_BROWSER_PORT: String(browserPort) },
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
  return { root, base };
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
    'heavenzfire_status', 'list_files', 'read_file', 'write_file', 'run_command',
    'browser_create_session', 'browser_list_sessions', 'browser_close_session',
    'browser_navigate', 'browser_click', 'browser_fill', 'browser_press',
    'browser_scroll', 'browser_back', 'browser_forward', 'browser_reload',
    'browser_snapshot', 'browser_screenshot'
  ]);
});

test('MCP file operations stay inside the authorized root and preserve UTF-8', async t => {
  const { base, root } = await startServer(t);
  const content = 'HeavenzFire — safe file write 🧪';
  const written = await rpc(base, 'tools/call', { name: 'write_file', arguments: { path: 'notes/test.txt', content } });
  assert.equal((await written.json()).result.structuredContent.written, true);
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
