'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');

const ENTRY = path.join(__dirname, 'heavenzfire-mcp.cjs');
const TOKEN = 'mcp-test-token-' + 'x'.repeat(48);

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', error => error ? reject(error) : resolve()));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function startServer(t, enableShell = false, branch = 'hf-mcp-test', browserPort, extraRoots = {}, stateDir) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-root-'));
  const oauthStateDir = stateDir || await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-oauth-state-'));
  const init = spawnSync('git', ['init', '-b', branch, root], { encoding: 'utf8', windowsHide: true });
  if (init.error || init.status !== 0) throw new Error('Git fixture init failed: ' + String(init.stderr || init.error));
  const port = await freePort();
  const child = spawn(process.execPath, [ENTRY], {
    env: { ...process.env, HF_MCP_HOST: '127.0.0.1', HF_MCP_PORT: String(port), HF_MCP_TOKEN: TOKEN, HF_MCP_ROOT: root, HF_MCP_EXTRA_ROOTS: JSON.stringify(extraRoots), HF_MCP_STATE_DIR: oauthStateDir, HF_MCP_ENABLE_SHELL: enableShell ? '1' : '0', ...(browserPort ? { HF_BROWSER_PORT: String(browserPort) } : {}) },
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
    for (const extraRoot of Object.values(extraRoots)) await fs.rm(extraRoot, { recursive: true, force: true });
    if (!stateDir) await fs.rm(oauthStateDir, { recursive: true, force: true });
  });
  return { root, base, branch, child, stateDir: oauthStateDir };
}

async function rpc(base, method, params = {}, token = TOKEN) {
  return fetch(base + '/mcp', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  });
}

async function createOAuthGrant(base) {
  const redirectUri = 'https://chatgpt.com/connector/oauth/callback';
  const authorize = new URLSearchParams({
    client_id: 'heavenzfire-gpt',
    redirect_uri: redirectUri,
    response_type: 'code',
    state: 'mcp-oauth-restart-test'
  });
  const page = await fetch(base + '/oauth/authorize?' + authorize.toString());
  assert.equal(page.status, 200);
  const approval = new URLSearchParams(authorize);
  approval.set('key', TOKEN);
  const approved = await fetch(base + '/oauth/authorize', {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: approval.toString()
  });
  assert.equal(approved.status, 302);
  const code = new URL(approved.headers.get('location')).searchParams.get('code');
  assert.ok(code);
  const tokenResponse = await fetch(base + '/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }).toString()
  });
  assert.equal(tokenResponse.status, 200);
  return tokenResponse.json();
}

test('OAuth access and refresh grants survive MCP restart without storing bearer secrets', async t => {
  const stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-oauth-persist-'));
  t.after(() => fs.rm(stateDir, { recursive: true, force: true }));
  const first = await startServer(t, false, 'hf-mcp-test', undefined, {}, stateDir);
  const issued = await createOAuthGrant(first.base);
  const statePath = path.join(stateDir, 'mcp-oauth-state.json');
  const persisted = JSON.parse(await fs.readFile(statePath, 'utf8'));
  assert.equal(persisted.version, 1);
  assert.equal(persisted.access.length, 1);
  assert.equal(persisted.refresh.length, 1);
  assert.equal(persisted.access[0][0].length, 64);
  assert.equal(persisted.refresh[0][0].length, 64);
  const diskText = await fs.readFile(statePath, 'utf8');
  assert.equal(diskText.includes(issued.access_token), false);
  assert.equal(diskText.includes(issued.refresh_token), false);

  first.child.kill();
  await new Promise(resolve => first.child.once('close', resolve));
  const second = await startServer(t, false, 'hf-mcp-test', undefined, {}, stateDir);
  const authenticated = await rpc(second.base, 'ping', {}, issued.access_token);
  assert.equal(authenticated.status, 200);
  assert.deepEqual((await authenticated.json()).result, {});

  const rotatedResponse = await fetch(second.base + '/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: issued.refresh_token }).toString()
  });
  assert.equal(rotatedResponse.status, 200);
  const rotated = await rotatedResponse.json();
  assert.ok(rotated.access_token);
  assert.ok(rotated.refresh_token);
  const reused = await fetch(second.base + '/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: issued.refresh_token }).toString()
  });
  assert.equal(reused.status, 400);
  const afterRotation = JSON.parse(await fs.readFile(statePath, 'utf8'));
  assert.equal(afterRotation.refresh.some(([hash]) => hash === persisted.refresh[0][0]), false);
  assert.equal(afterRotation.refresh.some(([hash]) => hash === require('node:crypto').createHash('sha256').update(rotated.refresh_token).digest('hex')), true);
});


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

test('workstation MCP normalizes structured tool output into content fallback', async t => {
  const { base } = await startServer(t);
  const response = await rpc(base, 'tools/call', { name: 'heavenzfire_status', arguments: {} });
  const payload = await response.json();
  assert.equal(payload.result.isError, false);
  assert.ok(Array.isArray(payload.result.content));
  assert.equal(payload.result.content[0].type, 'text');
  assert.equal(payload.result.content[0].text, JSON.stringify(payload.result.structuredContent));
});

test('adapter_run remains unavailable until its manifest and security review exist', async t => {
  const { base } = await startServer(t);
  const listed = await (await rpc(base, 'tools/list')).json();
  assert.equal(listed.result.tools.some(tool => tool.name === 'adapter_run'), false);
  const attempted = await rpc(base, 'tools/call', { name: 'adapter_run', arguments: { command: 'whoami' } });
  const payload = await attempted.json();
  assert.equal(payload.result.isError, true);
  assert.match(payload.result.content[0].text, /unknown_tool/);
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

test('named extra root is isolated, traversal-safe, and writable only on the hardbake branch', async t => {
  const extraRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-extra-'));
  const init = spawnSync('git', ['init', '-b', 'hardbake/local-orchestrator-dots', extraRoot], { encoding: 'utf8', windowsHide: true });
  if (init.error || init.status !== 0) throw new Error('Extra root Git fixture init failed: ' + String(init.stderr || init.error));
  await fs.writeFile(path.join(extraRoot, 'existing.txt'), 'scoped-read-ok');
  const { base } = await startServer(t, false, 'hf-mcp-test', undefined, { 'human-forge': extraRoot });

  const status = await rpc(base, 'tools/call', { name: 'heavenzfire_status', arguments: {} });
  assert.deepEqual((await status.json()).result.structuredContent.authorizedExtraScopes, ['human-forge']);

  const listed = await rpc(base, 'tools/call', { name: 'list_files', arguments: { path: '@human-forge' } });
  assert.equal((await listed.json()).result.structuredContent.entries.some(entry => entry.name === 'existing.txt'), true);

  const read = await rpc(base, 'tools/call', { name: 'read_file', arguments: { path: '@human-forge/existing.txt' } });
  assert.equal((await read.json()).result.structuredContent.content, 'scoped-read-ok');

  const write = await rpc(base, 'tools/call', { name: 'write_file', arguments: { path: '@human-forge/src/scoped.txt', content: 'scoped-write-ok' } });
  assert.equal((await write.json()).result.structuredContent.branch, 'hardbake/local-orchestrator-dots');
  assert.equal(await fs.readFile(path.join(extraRoot, 'src', 'scoped.txt'), 'utf8'), 'scoped-write-ok');

  const traversal = await rpc(base, 'tools/call', { name: 'write_file', arguments: { path: '@human-forge/../escape.txt', content: 'nope' } });
  assert.equal((await traversal.json()).result.isError, true);
  const unknown = await rpc(base, 'tools/call', { name: 'read_file', arguments: { path: '@other-scope/existing.txt' } });
  assert.match((await unknown.json()).result.content[0].text, /path_scope_not_authorized/);
  await assert.rejects(fs.access(path.join(path.dirname(extraRoot), 'escape.txt')));
});

test('named extra root refuses writes on any branch other than hardbake/local-orchestrator-dots', async t => {
  const extraRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-extra-branch-'));
  const init = spawnSync('git', ['init', '-b', 'backup/not-release', extraRoot], { encoding: 'utf8', windowsHide: true });
  if (init.error || init.status !== 0) throw new Error('Extra root Git fixture init failed: ' + String(init.stderr || init.error));
  const { base } = await startServer(t, false, 'hf-mcp-test', undefined, { 'human-forge': extraRoot });
  const response = await rpc(base, 'tools/call', { name: 'write_file', arguments: { path: '@human-forge/blocked.txt', content: 'must-not-write' } });
  assert.match((await response.json()).result.content[0].text, /extra_root_write_requires_hardbake_branch/);
  await assert.rejects(fs.access(path.join(extraRoot, 'blocked.txt')));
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

test('unimplemented legacy filesystem helpers are not advertised or callable', async t => {
  const { base } = await startServer(t);
  const listed = await (await rpc(base, 'tools/list')).json();
  const names = listed.result.tools.map(tool => tool.name);
  for (const name of ['list_directory', 'get_file_info', 'find_largest_files', 'search_files', 'create_directory']) {
    assert.equal(names.includes(name), false, name);
    const response = await rpc(base, 'tools/call', { name, arguments: { path: '.' } });
    assert.equal((await response.json()).result.isError, true, name);
  }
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

test('directory creation is not exposed; file writes remain blocked on main and master', async t => {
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
    assert.equal((await mkdir.json()).result.isError, true);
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

test('browser controls are not exposed until the Browser Platform adapter is wired', async t => {
  const { base } = await startServer(t);
  const listed = await (await rpc(base, 'tools/list')).json();
  const names = listed.result.tools.map(tool => tool.name);
  assert.equal(names.some(name => name.startsWith('browser_')), false);
  const attempted = await rpc(base, 'tools/call', {
    name: 'browser_create_session',
    arguments: { allowedOrigins: ['https://example.com'], startUrl: 'https://example.com' }
  });
  assert.equal((await attempted.json()).result.isError, true);
});