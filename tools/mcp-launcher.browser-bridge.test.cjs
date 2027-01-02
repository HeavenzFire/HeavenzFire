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
test('Gemini BrowserBridge launcher starts real MCP stdio and reports an unpaired extension honestly', { timeout: 15000 }, async t => {
  const port = await freePort();
  const token = Buffer.alloc(40, 'x').toString('hex');
  const child = spawn(process.execPath, [LAUNCHER, 'browser'], {
    cwd: ROOT, env: { ...process.env, HF_EXTENSION_ID: 'a'.repeat(32), HF_BRIDGE_TOKEN: token, HF_BRIDGE_PORT: String(port) },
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
  child.once('exit', code => { for (const waiter of pending.values()) waiter.reject(new Error('BrowserBridge exited: ' + code + ' ' + stderr)); pending.clear(); });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); lines.close(); });
  const rpc = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId; pending.set(id, { resolve, reject });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n', error => { if (error) { pending.delete(id); reject(error); } });
  });
  const initialized = await rpc('initialize');
  assert.equal(initialized.serverInfo.name, 'heavenzfire-browser-bridge');
  const discovered = await rpc('tools/list');
  assert.equal(discovered.tools.length, 5);
  assert.deepEqual(discovered.tools.map(tool => tool.name), ['capture_browser_evidence', 'list_tabs', 'get_metrics', 'read_tab', 'navigate_tab']);
  const offline = await rpc('tools/call', { name: 'list_tabs', arguments: {} });
  assert.equal(offline.isError, true);
  assert.equal(JSON.parse(offline.content[0].text).error.code, 'EXTENSION_OFFLINE');
});
