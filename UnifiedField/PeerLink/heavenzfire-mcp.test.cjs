'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const crypto = require('node:crypto');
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

async function startServer(t, enableShell = false, branch = 'hf-mcp-test', browserPort, extraRoots = {}, stateDir, rebaselineIntegrity = true, recovery = false, captureStderr = false) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-root-'));
  const oauthStateDir = stateDir || await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-oauth-state-'));
  const init = spawnSync('git', ['init', '-b', branch, root], { encoding: 'utf8', windowsHide: true });
  if (init.error || init.status !== 0) throw new Error('Git fixture init failed: ' + String(init.stderr || init.error));
  const port = await freePort();
  const child = spawn(process.execPath, [ENTRY], {
    env: { ...process.env, HF_MCP_HOST: '127.0.0.1', HF_MCP_PORT: String(port), HF_MCP_TOKEN: TOKEN, HF_MCP_OWNER_TOKEN_HASH: crypto.createHash('sha256').update(TOKEN).digest('hex'), HF_MCP_ROOT: root, HF_MCP_EXTRA_ROOTS: JSON.stringify(extraRoots), HF_MCP_STATE_DIR: oauthStateDir, HF_MCP_ENABLE_SHELL: enableShell ? '1' : '0', HF_MCP_INTEGRITY_RECOVERY: recovery ? '1' : '0', HF_MCP_INTEGRITY_REBASELINE: rebaselineIntegrity ? '1' : '0', HF_MCP_INTEGRITY_INITIALIZE: rebaselineIntegrity ? '1' : '0', ...(browserPort ? { HF_BROWSER_PORT: String(browserPort) } : {}) },
    stdio: captureStderr ? ['ignore', 'ignore', 'pipe'] : 'ignore'
  });
  let stderr = '';
  if (captureStderr) {
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { stderr += chunk; });
  }
  const closed = new Promise(resolve => child.once('close', resolve));
  const base = 'http://127.0.0.1:' + port;
  let ready = false;
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) {
      await closed;
      await fs.rm(root, { recursive: true, force: true });
      if (!stateDir) await fs.rm(oauthStateDir, { recursive: true, force: true });
      throw new Error('MCP server exited before becoming ready: ' + stderr);
    }
    try {
      const response = await fetch(base + '/health');
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  if (!ready) {
    child.kill();
    await closed;
    await fs.rm(root, { recursive: true, force: true });
    if (!stateDir) await fs.rm(oauthStateDir, { recursive: true, force: true });
    throw new Error('MCP server startup timed out: ' + stderr);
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
  assert.ok(health.toolCount >= 22);
  assert.equal(health.scope, 'repository');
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
    'heavenzfire_status', 'list_files', 'read_file', 'write_file', 'run_command', 'web_search', 'web_fetch', 'web_browse',
    'system_info', 'file_metadata', 'file_hash', 'secret_scan', 'git_workspace_status', 'toolchain_inventory',
    'lighthouse_status', 'dns_lookup', 'tls_inspect', 'http_inspect', 'robots_check', 'localhost_port_check',
    'integrity_status', 'adapter_inventory', 'integration_inventory', 'local_inference_status', 'adapter_run', 'ternary_consensus', 'integrity_verify'
  ]);
});

test('combined shell, authenticated recovery, and rebaseline starts MCP from anchor-only state', async t => {
  const crypto = require('node:crypto');
  const { createIntegrityLedger } = require('./mcp-integrity-ledger.cjs');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-combined-recovery-root-'));
  const stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-combined-recovery-state-'));
  t.after(async () => {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(stateDir, { recursive: true, force: true });
  });
  const init = spawnSync('git', ['init', '-b', 'hf-mcp-combined-recovery-test', root], { encoding: 'utf8', windowsHide: true });
  if (init.error || init.status !== 0) throw new Error('Git fixture init failed: ' + String(init.stderr || init.error));
  const ownerHash = crypto.createHash('sha256').update(TOKEN, 'utf8').digest('hex');
  const ledger = createIntegrityLedger({ directory: stateDir, key: Buffer.from(ownerHash, 'hex'), allowInitialize: true });
  ledger.append('pre-recovery.fixture', { preservedAnchor: true });
  await fs.rm(ledger.chainPath);
  assert.equal((await fs.readFile(ledger.anchorPath, 'utf8')).includes('"sequence":1'), true);
  const port = await freePort();
  const child = spawn(process.execPath, [ENTRY], {
    env: { ...process.env, HF_MCP_HOST: '127.0.0.1', HF_MCP_PORT: String(port), HF_MCP_OWNER_TOKEN_HASH: ownerHash,
      HF_MCP_STATE_DIR: stateDir, HF_MCP_ROOT: root, HF_MCP_EXTRA_ROOTS: '{}', HF_MCP_ENABLE_SHELL: '1',
      HF_MCP_INTEGRITY_RECOVERY: '1', HF_MCP_INTEGRITY_REBASELINE: '1', HF_MCP_INTEGRITY_INITIALIZE: '0' },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => {
    if (child.exitCode === null) child.kill();
    if (child.exitCode === null) await new Promise(resolve => child.once('close', resolve));
  });
  let health = null;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('Combined recovery startup exited: ' + stderr);
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/health');
      if (response.status === 200) { health = await response.json(); break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(health, 'combined recovery startup reaches the health endpoint: ' + stderr);
  assert.equal(health.ok, true);
  assert.equal(health.shellEnabled, true);
  assert.ok(health.toolCount >= 22);
  assert.equal(health.integrity.verified, true);
  assert.equal(health.integrity.sequence >= 3, true);
  const records = (await fs.readFile(path.join(stateDir, 'mcp-integrity-chain.jsonl'), 'utf8')).trim().split(String.fromCharCode(10)).map(line => JSON.parse(line));
  assert.ok(records.some(record => record.kind === 'runtime.baseline'));
  assert.ok(records.some(record => record.kind === 'runtime.started'));
  assert.equal(records.some(record => record.kind === 'pre-recovery.fixture'), false);
});

test('MCP refuses startup without an explicitly enrolled runtime source baseline', async t => {
  const stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-unenrolled-state-'));
  t.after(() => fs.rm(stateDir, { recursive: true, force: true }));
  const { createIntegrityLedger } = require('./mcp-integrity-ledger.cjs');
  const ownerKey = crypto.createHash('sha256').update(TOKEN, 'utf8').digest();
  createIntegrityLedger({ directory: stateDir, key: ownerKey, allowInitialize: true });

  await assert.rejects(
    startServer(t, false, 'hf-mcp-test', undefined, {}, stateDir, false, false, true),
    /runtime_source_baseline_missing_or_mismatch/
  );

  const enrolled = await startServer(t, false, 'hf-mcp-test', undefined, {}, stateDir, true);
  const health = await fetch(enrolled.base + '/health');
  assert.equal(health.status, 200, 'the same authenticated ledger starts after explicit enrollment');
  const payload = await health.json();
  assert.equal(payload.integrity.verified, true);
  assert.ok(payload.integrity.sequence >= 2);
});

test('MCP integrity tools expose a verified chain and record tool activity without arguments', async t => {
  const { base, stateDir } = await startServer(t);
  const listed = await rpc(base, 'tools/list');
  assert.equal(listed.status, 200);
  const statusResponse = await rpc(base, 'tools/call', { name: 'integrity_status', arguments: {} });
  const status = (await statusResponse.json()).result.structuredContent;
  assert.equal(status.verified, true);
  assert.ok(status.sequence >= 4);
  const records = (await fs.readFile(path.join(stateDir, 'mcp-integrity-chain.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.ok(records.some(record => record.kind === 'runtime.baseline'));
  assert.ok(records.some(record => record.kind === 'runtime.started'));
  assert.ok(records.some(record => record.kind === 'mcp.request'));
  assert.ok(records.some(record => record.kind === 'tool.call.started' && record.details.name === 'integrity_status'));
  assert.ok(records.some(record => record.kind === 'tool.call.completed' && record.details.outcome === 'success'));
  assert.equal(JSON.stringify(records).includes(TOKEN), false);
});

test('MCP closes its authenticated service boundary after runtime-chain tampering', async t => {
  const { base, stateDir } = await startServer(t);
  const first = await rpc(base, 'tools/list');
  assert.equal(first.status, 200);
  const chainPath = path.join(stateDir, 'mcp-integrity-chain.jsonl');
  const lines = (await fs.readFile(chainPath, 'utf8')).trim().split('\n');
  const record = JSON.parse(lines[0]);
  record.details.pid = 0;
  lines[0] = JSON.stringify(record);
  await fs.writeFile(chainPath, lines.join('\n') + '\n');
  const rejected = await rpc(base, 'tools/list');
  assert.equal(rejected.status, 503);
  await new Promise(resolve => setTimeout(resolve, 30));
  const health = await fetch(base + '/health').catch(() => null);
  assert.ok(!health || health.status === 503, 'health must fail closed with 503 or a closed listener');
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
  assert.equal((await unknown.json()).result.content[0].text, 'tool_call_failed');
  await assert.rejects(fs.access(path.join(path.dirname(extraRoot), 'escape.txt')));
});

test('named extra root refuses writes on any branch other than hardbake/local-orchestrator-dots', async t => {
  const extraRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-extra-branch-'));
  const init = spawnSync('git', ['init', '-b', 'backup/not-release', extraRoot], { encoding: 'utf8', windowsHide: true });
  if (init.error || init.status !== 0) throw new Error('Extra root Git fixture init failed: ' + String(init.stderr || init.error));
  const { base } = await startServer(t, false, 'hf-mcp-test', undefined, { 'human-forge': extraRoot });
  const response = await rpc(base, 'tools/call', { name: 'write_file', arguments: { path: '@human-forge/blocked.txt', content: 'must-not-write' } });
  assert.equal((await response.json()).result.content[0].text, 'tool_call_failed');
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
  assert.equal(payload.result.content[0].text, 'tool_call_failed');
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
  assert.equal((await secretRead.json()).result.content[0].text, 'tool_call_failed');

  const privateKeyWrite = await rpc(base, 'tools/call', {
    name: 'write_file',
    arguments: { path: 'approval-private.pem', content: 'must not overwrite' }
  });
  assert.equal((await privateKeyWrite.json()).result.content[0].text, 'tool_call_failed');

  const gitRead = await rpc(base, 'tools/call', {
    name: 'read_file',
    arguments: { path: '.git/config' }
  });
  assert.equal((await gitRead.json()).result.content[0].text, 'tool_call_failed');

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
  assert.equal((await linkedRead.json()).result.content[0].text, 'tool_call_failed');
});

test('directory creation is not exposed; file writes remain blocked on main and master', async t => {
  for (const branch of ['main', 'master']) {
    const { base, root } = await startServer(t, false, branch);
    const write = await rpc(base, 'tools/call', {
      name: 'write_file',
      arguments: { path: 'blocked.txt', content: 'must not write' }
    });
    assert.equal((await write.json()).result.content[0].text, 'tool_call_failed');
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
    assert.equal(payload.result.content[0].text, 'tool_call_failed');
  }
});

test('MCP refuses credential, private-key, and Git metadata file paths', async t => {
  const { base, root } = await startServer(t);
  await fs.writeFile(path.join(root, 'approval-private.pem'), 'fixture-private-key');
  const privateRead = await rpc(base, 'tools/call', {
    name: 'read_file',
    arguments: { path: 'approval-private.pem' }
  });
  assert.equal((await privateRead.json()).result.content[0].text, 'tool_call_failed');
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
test('MCP Apps browser render tool negotiates UI and exposes a readable resource', async t => {
  const { base } = await startServer(t);
  const initialized = await rpc(base, 'initialize');
  assert.equal(initialized.status, 200);
  const capabilities = (await initialized.json()).result.capabilities;
  assert.deepEqual(capabilities.extensions['io.modelcontextprotocol/ui'], {});

  const listed = await rpc(base, 'tools/list');
  const tools = (await listed.json()).result.tools;
  const byName = Object.fromEntries(tools.map(tool => [tool.name, tool]));
  assert.equal(byName.web_search._meta, undefined);
  assert.equal(byName.web_fetch._meta, undefined);
  assert.equal(byName.web_browse._meta.ui.resourceUri, 'ui://heavenzfire/browser');
  assert.equal(byName.web_browse._meta['openai/outputTemplate'], 'ui://heavenzfire/browser');

  const resourceList = await rpc(base, 'resources/list');
  assert.equal((await resourceList.json()).result.resources[0].uri, 'ui://heavenzfire/browser');
  const resourceRead = await rpc(base, 'resources/read', { uri: 'ui://heavenzfire/browser' });
  const contents = (await resourceRead.json()).result.contents[0];
  assert.equal(contents.mimeType, 'text/html;profile=mcp-app');
  assert.match(contents.text, /ui\/initialize/);
  assert.match(contents.text, /window\.openai/);
});

test('read-only local diagnostics expose twelve additive tools and preserve the existing tool surface', async t => {
  const { base, root, branch } = await startServer(t);
  const call = async (name, args = {}) => {
    const response = await rpc(base, 'tools/call', { name, arguments: args });
    assert.equal(response.status, 200);
    return (await response.json()).result;
  };
  const info = await call('system_info');
  assert.equal(info.structuredContent.platform, process.platform);
  assert.match(info.structuredContent.node, /^v/);

  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  const sample = 'safe local fixture\n';
  await fs.writeFile(path.join(root, 'src', 'sample.txt'), sample);
  const metadata = await call('file_metadata', { path: 'src/sample.txt' });
  assert.equal(metadata.structuredContent.bytes, Buffer.byteLength(sample));
  const hash = await call('file_hash', { path: 'src/sample.txt' });
  assert.equal(hash.structuredContent.digest, require('node:crypto').createHash('sha256').update(sample).digest('hex'));

  const fakeAwsKey = ['AKIA', '1234567890', 'ABCDEF'].join('');
  await fs.writeFile(path.join(root, 'src', 'fixture.js'), 'const AWS_KEY = "' + fakeAwsKey + '";\n');
  const scan = await call('secret_scan', { path: 'src' });
  assert.equal(scan.structuredContent.secret_values_returned, false);
  assert.equal(scan.structuredContent.finding_count, 1);
  assert.equal(scan.structuredContent.findings[0].pattern, 'aws_access_key_id');
  assert.equal(JSON.stringify(scan).includes(fakeAwsKey), false);

  const git = await call('git_workspace_status');
  assert.equal(git.structuredContent.branch, branch);
  assert.equal(git.structuredContent.head, null);
  assert.equal(git.structuredContent.unborn, true);
  assert.equal(git.structuredContent.read_only, true);

  const inventory = await call('toolchain_inventory');
  assert.equal(inventory.structuredContent.install_performed, false);
  assert.equal(inventory.structuredContent.telemetry_added, false);
  const lighthouse = await call('lighthouse_status');
  assert.equal(lighthouse.structuredContent.install_performed, false);
  assert.ok(Object.hasOwn(lighthouse.structuredContent, 'lighthouse_cli'));

  const dns = await call('dns_lookup', { host: 'localhost' });
  assert.ok(dns.structuredContent.count >= 1);
  assert.ok(dns.structuredContent.records.every(record => record.public === false));
});

test('HTTP headers, robots guidance and localhost port diagnostics work against a harmless local fixture', async t => {
  const { base } = await startServer(t);
  const server = http.createServer((req, res) => {
    if (req.url === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end('User-agent: *\nDisallow: /private\n');
    }
    res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
    res.end('fixture');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  const call = async (name, args) => {
    const response = await rpc(base, 'tools/call', { name, arguments: args });
    return (await response.json()).result;
  };

  const headers = await call('http_inspect', { url: 'http://127.0.0.1:' + port + '/' });
  assert.equal(headers.structuredContent.status, 200);
  assert.equal(headers.structuredContent.method, 'HEAD');
  assert.equal(headers.structuredContent.body_read, false);

  const robots = await call('robots_check', { url: 'http://127.0.0.1:' + port + '/', path: '/private/data' });
  assert.equal(robots.structuredContent.allowed_by_disallow_rules, false);
  assert.match(robots.structuredContent.note, /terms and rate limits/);

  const fetched = await call('web_fetch', { url: 'http://127.0.0.1:' + port + '/', max_chars: 100 });
  assert.equal(fetched.structuredContent.robots_checked, true);
  assert.equal(fetched.structuredContent.text, 'fixture');
  const disallowedFetch = await call('web_fetch', { url: 'http://127.0.0.1:' + port + '/private/data' });
  assert.equal(disallowedFetch.isError, true);

  const portCheck = await call('localhost_port_check', { port });
  assert.equal(portCheck.structuredContent.open, true);
  const blocked = await call('localhost_port_check', { host: 'example.com', port });
  assert.equal(blocked.isError, true);
});

test('web_browse returns server-rendered title, readable text and links without iframe dependency', async t => {
  const { base } = await startServer(t);
  const page = http.createServer((req, res) => {
    if (req.url === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end('User-agent: *\nAllow: /\n');
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><title>Example Fixture Page</title><style>.hidden{display:none}</style></head><body><h1>Readable heading</h1><p>Server rendered content works.</p><a href="/next">Next page</a><script>secretShouldNotRender()</script></body></html>');
  });
  await new Promise(resolve => page.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => page.close(resolve)));
  const url = 'http://127.0.0.1:' + page.address().port + '/';
  const response = await rpc(base, 'tools/call', { name: 'web_browse', arguments: { url } });
  const result = (await response.json()).result;
  assert.equal(result.isError, false);
  const data = result.structuredContent;
  assert.equal(data.ok, true);
  assert.equal(data.source, 'server_fetch');
  assert.equal(data.title, 'Example Fixture Page');
  assert.match(data.text, /Readable heading/);
  assert.match(data.text, /Server rendered content works/);
  assert.doesNotMatch(data.text, /secretShouldNotRender|hidden/);
  assert.equal(data.links.length, 1);
  assert.equal(data.links[0].url, url + 'next');
  assert.equal(data.iframe_url, null, 'non-allowlisted domains must never be embedded');
  assert.equal(data.fallback_used, false);

  const resource = await rpc(base, 'resources/read', { uri: 'ui://heavenzfire/browser' });
  const widget = (await resource.json()).result.contents[0].text;
  assert.match(widget, /textContent/);
  assert.match(widget, /Loading readable page text/);
  assert.doesNotMatch(widget, /iframe id="f"|f\.src=url/);
  assert.match(widget, /Optional allowlisted page view/);
  assert.match(widget, /setAttribute\('sandbox'/);
  assert.match(widget, /startsWith/);
});

test('web_browse falls back to web_fetch when the first server-side attempt fails', async t => {
  const { base } = await startServer(t);
  let robotsRequests = 0;
  const page = http.createServer((req, res) => {
    if (req.url === '/robots.txt') {
      robotsRequests++;
      if (robotsRequests === 1) {
        res.writeHead(503, { 'content-type': 'text/plain' });
        return res.end('temporary robots failure');
      }
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end('User-agent: *\nAllow: /\n');
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html><head><title>Fallback Fixture</title></head><body>Fetched by web_fetch fallback.</body></html>');
  });
  await new Promise(resolve => page.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => page.close(resolve)));
  const url = 'http://127.0.0.1:' + page.address().port + '/';
  const response = await rpc(base, 'tools/call', { name: 'web_browse', arguments: { url } });
  const result = (await response.json()).result;
  assert.equal(result.isError, false);
  const data = result.structuredContent;
  assert.equal(data.ok, true);
  assert.equal(data.source, 'web_fetch_fallback');
  assert.equal(data.fallback_used, true);
  assert.match(data.primary_error, /robots_unavailable/);
  assert.equal(data.title, 'Fallback Fixture');
  assert.match(data.text, /Fetched by web_fetch fallback/);
  assert.ok(robotsRequests >= 2);
});

test('web_browse has bounded search and allowlisted iframe last-resort routes', async () => {
  const source = await fs.readFile(ENTRY, 'utf8');
  const fallbackSource = await fs.readFile(path.join(__dirname, 'web-browse-fallback.cjs'), 'utf8');
  assert.match(fallbackSource, /internalCall\('web_search', \{ query, max_results: 10 \}\)/);
  assert.match(fallbackSource, /const pageRequest = Boolean\(args\.url\)/);
  assert.match(fallbackSource, /if \(target && target\.protocol === 'https:' && allowedFrameHost\(target\.hostname\)\)/);
  assert.match(source, /current\.protocol === 'https:' && allowedFrameHost\(current\.hostname\)/);
  assert.match(source, /current\.protocol === 'https:' && allowedFrameHost\(current\.hostname\)/);
  assert.match(source, /frameDomains: \['https:\/\/bing\.com','https:\/\/\*\.bing\.com'/);
  assert.doesNotMatch(source, /frameDomains: \[[^\]]*example\.com/i);
  assert.match(source, /startsWith\('http:\/\/'\).*startsWith\('https:\/\/'\)/);
});

test('web_browse invalid and unreachable targets return an honest nonblank result', async t => {
  const { base } = await startServer(t);
  const invalid = await rpc(base, 'tools/call', { name: 'web_browse', arguments: { url: 'file:///etc/passwd' } });
  const invalidResult = (await invalid.json()).result.structuredContent;
  assert.equal(invalidResult.ok, false);
  assert.match(invalidResult.text, /only_http_https|credentials/);
  assert.ok(invalidResult.text.length > 0);
  assert.equal(invalidResult.iframe_url, null);

  const privateTarget = await rpc(base, 'tools/call', { name: 'web_browse', arguments: { url: 'http://192.168.1.1/private' } });
  const privateResult = (await privateTarget.json()).result.structuredContent;
  assert.ok(typeof privateResult.text === 'string' && privateResult.text.length > 0);
  if (!privateResult.ok) assert.equal(privateResult.source, 'error');
  assert.equal(privateResult.iframe_url, null);
});

test('network diagnostics reject private remote targets and nonstandard remote TLS ports', async t => {
  const { base } = await startServer(t);
  const privateTarget = await rpc(base, 'tools/call', { name: 'http_inspect', arguments: { url: 'http://192.168.1.1/' } });
  assert.equal((await privateTarget.json()).result.isError, true);
  const tlsPort = await rpc(base, 'tools/call', { name: 'tls_inspect', arguments: { host: 'example.com', port: 8443 } });
  assert.equal((await tlsPort.json()).result.isError, true);
  const invalidTls = await rpc(base, 'tools/call', { name: 'tls_inspect', arguments: { host: 'localhost', port: 8443 } });
  assert.equal((await invalidTls.json()).result.isError, true);
});

test('secret scan of a single file is bounded to that file', async t => {
  const { base, root } = await startServer(t);
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await fs.mkdir(path.join(root, 'other'), { recursive: true });
  await fs.writeFile(path.join(root, 'src', 'only.js'), 'password = "012345678901234567890123";\n');
  await fs.writeFile(path.join(root, 'other', 'unrelated.js'), 'token = "abcdefghijklmnopqrstuvwxyz";\n');
  const response = await rpc(base, 'tools/call', { name: 'secret_scan', arguments: { path: 'src/only.js' } });
  const result = (await response.json()).result.structuredContent;
  assert.equal(result.scanned_files, 1);
  assert.equal(result.finding_count, 1);
  assert.equal(result.findings[0].path, 'src/only.js');
});


test('baseline reapproval alone never creates a missing integrity chain or anchor', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-integrity-missing-root-'));
  const stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-integrity-missing-state-'));
  t.after(async () => {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(stateDir, { recursive: true, force: true });
  });
  const init = spawnSync('git', ['init', '-b', 'hf-mcp-integrity-test', root], { encoding: 'utf8', windowsHide: true });
  if (init.error || init.status !== 0) throw new Error('Git fixture init failed: ' + String(init.stderr || init.error));
  const port = await freePort();
  const child = spawn(process.execPath, [ENTRY], {
    env: {
      ...process.env,
      HF_MCP_HOST: '127.0.0.1',
      HF_MCP_PORT: String(port),
      HF_MCP_TOKEN: TOKEN,
      HF_MCP_ROOT: root,
      HF_MCP_EXTRA_ROOTS: '{}',
      HF_MCP_STATE_DIR: stateDir,
      HF_MCP_INTEGRITY_REBASELINE: '1',
      HF_MCP_INTEGRITY_INITIALIZE: '0'
    },
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { stderr += chunk; });
  const exitCode = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('MCP failed to fail closed for missing integrity state')); }, 5000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); resolve(code); });
  });
  assert.equal(exitCode, 1);
  assert.match(stderr, /integrity_chain_anchor_pair_missing/);
  await assert.rejects(fs.access(path.join(stateDir, 'mcp-integrity-chain.jsonl')));
  await assert.rejects(fs.access(path.join(stateDir, 'mcp-integrity-anchor.json')));
});

test('runtime integrity closure covers the launched MCP, PeerLink, Orchestrator, Dots, and browser services', async () => {
  const source = await fs.readFile(ENTRY, 'utf8');
  const match = source.match(/const RUNTIME_INTEGRITY_FILES = \[([\s\S]*?)\n\];/);
  assert.ok(match, 'runtime integrity file list must be explicit');
  const relativeFiles = [...match[1].matchAll(/'([^']+)'/g)].map(item => item[1]);
  assert.ok(relativeFiles.length >= 40, 'runtime integrity must cover the full local service stack');
  assert.equal(new Set(relativeFiles).size, relativeFiles.length, 'runtime integrity paths must be unique');
  for (const relative of relativeFiles) {
    const target = path.resolve(__dirname, relative);
    const stat = await fs.stat(target);
    assert.ok(stat.isFile(), 'runtime integrity dependency exists: ' + relative);
  }
});

test('original MCP tool inventory and web tools remain present', async () => {
  const source = await fs.readFile(ENTRY, 'utf8');
  const match = source.match(/const TOOLS = \[([\s\S]*?)\n\];/);
  assert.ok(match, 'MCP tool inventory must be explicit');
  const names = [...match[1].matchAll(/\{\s*name:\s*'([^']+)'/g)].map(item => item[1]);
  const expected = [
    'heavenzfire_status','list_files','read_file','write_file','run_command',
    'web_search','web_fetch','web_browse','system_info','file_metadata',
    'file_hash','secret_scan','git_workspace_status','toolchain_inventory',
    'lighthouse_status','dns_lookup','tls_inspect','http_inspect','robots_check',
    'localhost_port_check','integrity_status','integrity_verify'
  ];
  for (const name of expected) assert.ok(names.includes(name), 'original MCP tool remains registered: ' + name);
  assert.ok(names.length >= expected.length);
});

test('MCP launcher has no missing integrity-script or Get-FileHash dependency', async () => {
  const launcher = await fs.readFile(path.join(__dirname, 'Start-HeavenzFire-MCP.ps1'), 'utf8');
  assert.doesNotMatch(launcher, /MCP-Integrity\.ps1/);
  assert.doesNotMatch(launcher, /Get-FileHash/);
  assert.match(launcher, /SHA256/);
  assert.match(launcher, /RebaselineIntegrity/);
});

test('low-memory inference defaults prefer the observed Ollama models without downloading', async () => {
  const bridge = await fs.readFile(path.join(__dirname, 'Start-HeavenzFire-Bridge.ps1'), 'utf8');
  assert.match(bridge, /qwen2\.5:0\.5b/);
  assert.match(bridge, /gemma3:1b/);
  assert.match(bridge, /No supported low-memory model is installed/);
  assert.doesNotMatch(bridge, /ollama pull/i);
});

test('BrowserBridgeMV3 and Browser Platform coexist without replacement', async () => {
  const extension = path.resolve(__dirname, '../BrowserBridgeMV3');
  const platform = path.resolve(__dirname, '../BrowserPlatform');
  assert.ok((await fs.stat(path.join(extension, 'manifest.json'))).isFile());
  assert.ok((await fs.stat(path.join(extension, 'background.js'))).isFile());
  assert.ok((await fs.stat(path.join(platform, 'server.cjs'))).isFile());
});

test('watchdog preserves existing processes and refuses duplicate legacy tasks', async () => {
  const watchdog = await fs.readFile(path.resolve(__dirname, '../../tools/watchdog/HeavenzFire-Watchdog.ps1'), 'utf8');
  const installer = await fs.readFile(path.resolve(__dirname, '../../tools/watchdog/Install-HeavenzFire-Watchdog.ps1'), 'utf8');
  assert.doesNotMatch(watchdog, /Stop-Process/);
  assert.match(watchdog, /Dots environment token conflicts with DPAPI token/);
  assert.match(installer, /Start-HeavenzFire-MCPWatchdog\.ps1/);
  assert.match(installer, /mcp-watchdog\.cjs/);
  assert.match(installer, /Existing legacy MCP\/bridge task/);
});

test('Dots token persistence is DPAPI-protected and requires explicit initialization', async () => {
  const initializer = await fs.readFile(path.resolve(__dirname, '../Dots/Initialize-HeavenzFire-DotsToken.ps1'), 'utf8');
  assert.match(initializer, /ProtectedData\]::Protect/);
  assert.match(initializer, /InitializeNewToken/);
  assert.match(initializer, /PersistExistingToken/);
  assert.match(initializer, /refusing overwrite/i);
  assert.doesNotMatch(initializer, /Write-Host\s+\$Token/);
  const workerConfig = await fs.readFile(path.resolve(__dirname, '../Dots/Set-HeavenzFire-DotsWorker.ps1'), 'utf8');
  assert.match(workerConfig, /ParameterSetName='Enable'/);
  assert.match(workerConfig, /ParameterSetName='Disable'/);
});


test('recovery is startup-only and runtime tampering fails closed', async t => {
  const { base, stateDir } = await startServer(t, false, 'hf-mcp-test', undefined, {}, undefined, true, true);
  const first = await rpc(base, 'tools/list');
  assert.equal(first.status, 200);
  const chainPath = path.join(stateDir, 'mcp-integrity-chain.jsonl');
  const lines = (await fs.readFile(chainPath, 'utf8')).trim().split('\n');
  const record = JSON.parse(lines[0]);
  record.details.pid = -999;
  lines[0] = JSON.stringify(record);
  await fs.writeFile(chainPath, lines.join('\n') + '\n');
  const rejected = await rpc(base, 'tools/list');
  assert.equal(rejected.status, 503);
  const health = await fetch(base + '/health').catch(() => null);
  assert.ok(!health || health.status === 503, 'health must fail closed with 503 or a closed listener');
});

test('six simultaneous MCP connections complete with a continuous integrity sequence', async t => {
  const { base, stateDir } = await startServer(t);
  const before = await rpc(base, 'tools/list');
  assert.equal(before.status, 200);
  const responses = await Promise.all(Array.from({ length: 6 }, () => rpc(base, 'tools/list')));
  assert.deepEqual(responses.map(response => response.status), [200, 200, 200, 200, 200, 200]);
  const chainPath = path.join(stateDir, 'mcp-integrity-chain.jsonl');
  const records = (await fs.readFile(chainPath, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(records.map(record => record.sequence), Array.from({ length: records.length }, (_, index) => index + 1));
  assert.equal(new Set(records.map(record => record.sequence)).size, records.length);
});

test('web_browse follows validated cross-host redirects and returns readable content text', async t => {
  const { base } = await startServer(t);
  const dest = http.createServer((req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(200); return res.end('User-agent: *\nAllow: /\n'); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html><head><title>Redirected Page</title></head><body>Cross host redirect works.</body></html>');
  });
  await new Promise(r => dest.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => dest.close(r)));
  const src = http.createServer((req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(200); return res.end('User-agent: *\nAllow: /\n'); }
    res.writeHead(302, { location: 'http://127.0.0.1:' + dest.address().port + '/final' });
    res.end();
  });
  await new Promise(r => src.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => src.close(r)));
  const response = await rpc(base, 'tools/call', { name: 'web_browse', arguments: { url: 'http://localhost:' + src.address().port + '/' } });
  const result = (await response.json()).result;
  assert.equal(result.structuredContent.ok, true);
  assert.equal(result.structuredContent.title, 'Redirected Page');
  assert.match(result.content[0].text, /Redirected Page/);
  assert.match(result.content[0].text, /Cross host redirect works/);
});

test('web_browse bare domains normalize to https and invalid domains fail honestly', async t => {
  const source = await fs.readFile(ENTRY, 'utf8');
  assert.match(source, /bareDomain/);
  assert.match(source, /'https:\/\/' \+ t/);
  assert.match(source, /https:\/\/wikipedia\.org','https:\/\/\*\.wikipedia\.org/);
  const { base } = await startServer(t);
  const bad = await rpc(base, 'tools/call', { name: 'web_browse', arguments: { url: 'notadomain' } });
  const badResult = (await bad.json()).result.structuredContent;
  assert.equal(badResult.ok, false);
  assert.ok(badResult.text.length > 0);
});

test('adapter tools are exposed: inventory counts and scope-gated dry-run', async t => {
  const { base } = await startServer(t);
  const inv = await rpc(base, 'tools/call', { name: 'adapter_inventory', arguments: {} });
  const invResult = (await inv.json()).result.structuredContent;
  assert.equal(invResult.counts.total, 49);
  assert.equal(invResult.counts.command, 39);
  assert.equal(invResult.counts.stubbed, 10);
  assert.equal(invResult.counts.non_command, 10);
  const scope = { ownerApproved: true, expiresAt: new Date(Date.now() + 3600e3).toISOString(), targets: ['example.com'] };
  const dry = await rpc(base, 'tools/call', { name: 'adapter_run', arguments: { adapter: 'httpx', target: 'example.com', scope } });
  const dryResult = (await dry.json()).result.structuredContent;
  assert.equal(dryResult.dry_run, true);
  assert.equal(dryResult.ternary, 0);
  const denied = await rpc(base, 'tools/call', { name: 'adapter_run', arguments: { adapter: 'httpx', target: 'evil.test', scope } });
  assert.equal((await denied.json()).result.structuredContent.ternary, -1);
});

test('nine-seat ternary consensus exposes nine isolated pipelines and persists per-seat records', async t => {
  const { base } = await startServer(t);
  const beforeResponse = await rpc(base, 'tools/call', { name: 'integrity_verify', arguments: {} });
  const before = (await beforeResponse.json()).result.structuredContent;
  assert.equal(before.verified, true);

  const response = await rpc(base, 'tools/call', { name: 'ternary_consensus', arguments: {
    task: 'Assess a bounded synthetic test claim.',
    seed: 'mcp-nine-seat-test-seed'
  } });
  assert.equal(response.status, 200);
  const result = (await response.json()).result.structuredContent;
  assert.equal(result.schema, 'heavenzfire.ternary-result.v2');
  assert.equal(result.seats.length, 9);
  assert.equal(result.cross_verification.length, 9);
  assert.equal(result.pipeline_health.length, 9);
  assert.equal(result.quorum.met, true);
  assert.equal(result.ternary, 0);
  assert.equal(result.external_provider_calls, false);
  assert.ok(result.seats.every(seat => seat.error_code === 'PROVIDER_CALLS_DISABLED'));
  assert.ok(result.seats.every(seat => seat.vote === 0));
  assert.ok(result.run_ledger.some(entry => entry.type === 'first_pass.committed'));
  assert.ok(result.run_ledger.some(entry => entry.type === 'aggregate.completed'));

  const afterResponse = await rpc(base, 'tools/call', { name: 'integrity_verify', arguments: {} });
  const after = (await afterResponse.json()).result.structuredContent;
  assert.equal(after.verified, true);
  assert.ok(after.sequence >= before.sequence + result.run_ledger.length);
});

test('adapter_run executes the six phaselock phases and persists hashed ledger records', async t => {
  const { base } = await startServer(t);
  const beforeResponse = await rpc(base, 'tools/call', { name: 'integrity_verify', arguments: {} });
  const before = (await beforeResponse.json()).result.structuredContent;
  assert.equal(before.verified, true);

  const scope = { ownerApproved: true, expiresAt: new Date(Date.now() + 3600e3).toISOString(), targets: ['example.com'] };
  const response = await rpc(base, 'tools/call', { name: 'adapter_run', arguments: {
    adapter: 'httpx', target: 'example.com', scope, seed: 'mcp-adapter-phase-seed'
  } });
  assert.equal(response.status, 200);
  const result = (await response.json()).result.structuredContent;
  assert.equal(result.schema, 'heavenzfire.adapter-result.v2');
  assert.deepEqual(result.phase_sequence, ['validate_input','authorize','execute','verify','ledger','return']);
  assert.deepEqual(result.phases.map(phase => phase.phase), result.phase_sequence);
  assert.equal(result.ternary, 0);
  assert.equal(result.execution_ok, true);
  assert.equal(result.verification.route, 'deterministic_plan_recomputation');
  assert.equal(result.verification.semantic_verified, false);
  assert.equal(result.ledger_recorded, true);
  assert.equal(result.ledger_complete, true);
  assert.equal(result.ledger_records_written, 7);
  assert.match(result.input_hash, /^[a-f0-9]{64}$/);

  const afterResponse = await rpc(base, 'tools/call', { name: 'integrity_verify', arguments: {} });
  const after = (await afterResponse.json()).result.structuredContent;
  assert.equal(after.verified, true);
  assert.ok(after.sequence >= before.sequence + 7);
});

test('web_browse web_fetch fallback renders fixture text and persists one correlated internal call', async t => {
  const { base } = await startServer(t);
  let pageRequests = 0;
  const fixture = http.createServer((req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(404); res.end(''); return; }
    if (req.url === '/') {
      pageRequests++;
      if (pageRequests === 1) { res.writeHead(503); res.end('primary route fixture failure'); return; }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<html><head><title>Fallback Fixture</title></head><body><h1>Readable fallback content</h1><a href="/next">Next page</a></body></html>');
      return;
    }
    res.writeHead(404); res.end('not found');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => fixture.close(resolve)));
  const port = fixture.address().port;
  const beforeResponse = await rpc(base, 'tools/call', { name: 'integrity_verify', arguments: {} });
  const before = (await beforeResponse.json()).result.structuredContent;

  const response = await rpc(base, 'tools/call', { name: 'web_browse', arguments: { url: 'http://127.0.0.1:' + port + '/' } });
  assert.equal(response.status, 200);
  const result = (await response.json()).result.structuredContent;
  assert.equal(result.ok, true);
  assert.equal(result.source, 'web_fetch_fallback');
  assert.match(result.title, /Fallback Fixture/);
  assert.match(result.text, /Readable fallback content/);
  assert.ok(result.links.some(link => link.url.endsWith('/next')));
  assert.equal(result.internal_calls, 1);
  assert.ok(result.trace_id);

  const afterResponse = await rpc(base, 'tools/call', { name: 'integrity_verify', arguments: {} });
  const after = (await afterResponse.json()).result.structuredContent;
  assert.equal(after.verified, true);
  assert.ok(after.sequence >= before.sequence + 4);
});

test('LIVE web acceptance: three non-allowlisted domains, direct fetch/search, invalid target, and iframe-only failure',
  { skip: process.env.HF_LIVE_WEB_ACCEPTANCE !== '1' }, async t => {
    const { base } = await startServer(t);
    const beforeResponse = await rpc(base, 'tools/call', { name: 'integrity_verify', arguments: {} });
    const before = (await beforeResponse.json()).result.structuredContent;
    assert.equal(before.verified, true);

    const pages = [
      'https://example.com/',
      'https://www.iana.org/domains/reserved',
      'https://www.python.org/'
    ];
    const pageResults = [];
    for (const url of pages) {
      const response = await rpc(base, 'tools/call', { name: 'web_browse', arguments: { url } });
      assert.equal(response.status, 200);
      const result = (await response.json()).result.structuredContent;
      assert.equal(result.ok, true, url + ' ' + JSON.stringify(result).slice(0, 500));
      assert.ok(result.title && result.title.length > 0, url);
      assert.ok(result.text && result.text.trim().length > 100, url);
      assert.ok(Array.isArray(result.links), url);
      assert.equal(result.iframe_url, null, url + ' is not allowlisted');
      assert.ok(result.trace_id, url);
      pageResults.push({ url, title: result.title, text_length: result.text.length, links: result.links.length, source: result.source, status: result.status });
    }
    assert.equal(pageResults.length, 3);

    const fetchedResponse = await rpc(base, 'tools/call', { name: 'web_fetch', arguments: { url: 'https://example.com/', max_chars: 5000 } });
    const fetched = (await fetchedResponse.json()).result.structuredContent;
    assert.ok(fetched.text && fetched.text.includes('Example Domain'));

    const searchedResponse = await rpc(base, 'tools/call', { name: 'web_search', arguments: { query: 'IANA-managed Reserved Domains', max_results: 5 } });
    const searched = (await searchedResponse.json()).result.structuredContent;
    assert.ok(Array.isArray(searched.results) && searched.results.length > 0);

    const invalidResponse = await rpc(base, 'tools/call', { name: 'web_browse', arguments: {
      url: 'https://heavenzfire-unreachable-check-20261228.invalid/'
    } });
    const invalid = (await invalidResponse.json()).result.structuredContent;
    assert.equal(invalid.ok, false);
    assert.equal(invalid.error_code, 'PAGE_FETCH_FAILED');
    assert.equal(invalid.internal_calls, 1);

    const iframeResponse = await rpc(base, 'tools/call', { name: 'web_browse', arguments: { url: 'https://www.wikipedia.org:1/' } });
    const iframe = (await iframeResponse.json()).result.structuredContent;
    assert.equal(iframe.ok, false);
    assert.equal(iframe.error_code, 'PAGE_TEXT_UNAVAILABLE');
    assert.equal(iframe.source, 'allowlisted_iframe_fallback');
    assert.equal(iframe.iframe_url, 'https://www.wikipedia.org:1/');

    const afterResponse = await rpc(base, 'tools/call', { name: 'integrity_verify', arguments: {} });
    const after = (await afterResponse.json()).result.structuredContent;
    assert.equal(after.verified, true);
    assert.ok(after.sequence > before.sequence);
    console.log('[live-web-acceptance]', JSON.stringify({ pageResults, directFetchTextLength: fetched.text.length,
      searchResultCount: searched.results.length, invalidError: invalid.error_code, iframeError: iframe.error_code,
      integritySequenceDelta: after.sequence - before.sequence }));
  });

test('integration inventory exposes all 15 typed surfaces and the expanded MCP tool registry', async t => {
  const { base } = await startServer(t);
  const listResponse = await rpc(base, 'tools/list', {});
  const listed = (await listResponse.json()).result.tools;
  const names = listed.map(tool => tool.name);
  assert.equal(names.length, 27);
  assert.ok(names.includes('integration_inventory'));
  assert.ok(names.includes('local_inference_status'));

  const response = await rpc(base, 'tools/call', { name: 'integration_inventory', arguments: {} });
  const inventory = (await response.json()).result.structuredContent;
  assert.equal(inventory.counts.discovered, 18);
  assert.equal(inventory.counts.mapped, 18);
  assert.equal(inventory.counts.unmapped, 0);
  assert.equal(inventory.counts.excluded_pending_auth, 5);
  assert.equal(inventory.counts.policy_only_no_devices, 1);
});

test('LIVE owner-loopback local inference inventory is phase-locked and ledgered',
  { skip: process.env.HF_LIVE_LOCAL_INTEGRATIONS !== '1' }, async t => {
    const { base } = await startServer(t);
    const beforeResponse = await rpc(base, 'tools/call', { name: 'integrity_verify', arguments: {} });
    const before = (await beforeResponse.json()).result.structuredContent;
    const response = await rpc(base, 'tools/call', { name: 'local_inference_status', arguments: {} });
    assert.equal(response.status, 200);
    const result = (await response.json()).result.structuredContent;
    assert.equal(result.adapter_id, 'local-inference');
    assert.deepEqual(result.phase_sequence, ['validate_input','authorize','execute','verify','ledger','return']);
    assert.deepEqual(result.phases.map(phase => phase.phase), result.phase_sequence);
    assert.equal(result.external_network_used, false);
    assert.equal(result.inference_generated, false);
    assert.equal(result.ledger_complete, true);
    assert.equal(result.ledger_records_written, 7);
    assert.equal(result.verification.route, 'inference-fabric-models-vs-ollama-cli-list');
    assert.equal(result.verification.agreement, true);
    assert.equal(result.model_count, result.cli_model_count);
    assert.deepEqual(result.models, ['gemma3:1b','qwen3:0.6b']);
    assert.equal(result.status, 'ready');
    assert.equal(result.ternary, 1);
    assert.equal(result.error_code, null);

    const afterResponse = await rpc(base, 'tools/call', { name: 'integrity_verify', arguments: {} });
    const after = (await afterResponse.json()).result.structuredContent;
    assert.equal(after.verified, true);
    assert.ok(after.sequence >= before.sequence + 7);
  });
