'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');

const ENTRY = path.join(__dirname, 'heavenzfire-mcp.cjs');
const TOKEN = 'mcp-test-token-' + 'x'.repeat(48);

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', error => error ? reject(error) : resolve()));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function startServer(t, enableShell = false) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-root-'));
  const port = await freePort();
  const child = spawn(process.execPath, [ENTRY], {
    env: { ...process.env, HF_MCP_HOST: '127.0.0.1', HF_MCP_PORT: String(port), HF_MCP_TOKEN: TOKEN, HF_MCP_ROOT: root, HF_MCP_ENABLE_SHELL: enableShell ? '1' : '0' },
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
    'heavenzfire_status', 'list_files', 'read_file', 'write_file', 'run_command'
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
