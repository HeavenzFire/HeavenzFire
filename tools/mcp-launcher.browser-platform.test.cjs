'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const path = require('node:path');
const readline = require('node:readline');
const { spawn } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..');
const LAUNCHER = path.join(ROOT, 'tools', 'mcp-launcher.cjs');
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', error => error ? reject(error) : resolve()));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}
test('Gemini BrowserPlatform launcher starts its local service and exposes live MCP tools', { timeout: 60000 }, async t => {
  const port = await freePort();
  const child = spawn(process.execPath, [LAUNCHER, 'browser-platform'], {
    cwd: ROOT, env: { ...process.env, HF_BROWSER_PORT: String(port), HF_BROWSER_MODE: 'local' },
    stdio: ['pipe', 'pipe', 'pipe']
  });
  const pending = new Map();
  let nextId = 0, stderr = '';
  const lines = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  lines.on('line', line => {
    let message; try { message = JSON.parse(line); } catch { return; }
    const waiter = pending.get(message.id);
    if (waiter) { pending.delete(message.id); if (message.error) waiter.reject(new Error(message.error.message)); else waiter.resolve(message.result); }
  });
  child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
  child.once('exit', code => { for (const waiter of pending.values()) waiter.reject(new Error('BrowserPlatform launcher exited: ' + code + ' ' + stderr)); pending.clear(); });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); lines.close(); });
  const rpc = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId; pending.set(id, { resolve, reject });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n', error => { if (error) { pending.delete(id); reject(error); } });
  });
  const initialized = await rpc('initialize', {
    protocolVersion: '2025-03-26', capabilities: {},
    clientInfo: { name: 'heavenzfire-launcher-test', version: '1.0.0' }
  });
  assert.equal(initialized.serverInfo.name, 'heavenzfire-browser-platform');
  const discovered = await rpc('tools/list');
  assert.equal(discovered.tools.length, 13);
  const created = await rpc('tools/call', { name: 'browser_create_session', arguments: { allowedOrigins: ['https://example.test'] } });
  assert.notEqual(created.isError, true, created.content?.[0]?.text);
  const session = JSON.parse(created.content[0].text).session;
  assert.ok(session.id);
  const closed = await rpc('tools/call', { name: 'browser_close_session', arguments: { sessionId: session.id } });
  assert.equal(JSON.parse(closed.content[0].text).closed, true);
});
