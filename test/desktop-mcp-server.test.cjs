'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createBridgeServer, isWithin } = require('../UnifiedField/PeerLink/desktop-mcp-server.cjs');

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'heavenzfire-mcp-'));
  const root = path.join(base, 'authorized');
  const outside = path.join(base, 'outside');
  await fs.mkdir(root);
  await fs.mkdir(outside);
  const token = 'test-token-' + 'x'.repeat(48);
  const { server, roots } = await createBridgeServer({ token, roots: [root] });
  const authorizedRoot = roots[0];
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const endpoint = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await fs.rm(base, { recursive: true, force: true });
  });
  async function rpc(method, params = {}, id = 1, auth = token) {
    const response = await fetch(endpoint + '/mcp', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + auth, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params })
    });
    return { status: response.status, body: response.status === 202 ? null : await response.json() };
  }
  return { base, root: authorizedRoot, outside, endpoint, rpc, token };
}

test('health and MCP initialization respond', async t => {
  const f = await fixture(t);
  const health = await fetch(f.endpoint + '/health');
  assert.equal(health.status, 200);
  assert.equal((await health.json()).service, 'heavenzfire-desktop-mcp');
  const init = await f.rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.body.result.protocolVersion, '2025-03-26');
  assert.equal(init.body.result.serverInfo.name, 'heavenzfire-desktop');
});

test('rejects incorrect bearer credentials', async t => {
  const f = await fixture(t);
  const result = await f.rpc('tools/list', {}, 2, 'wrong-token');
  assert.equal(result.status, 401);
});

test('lists tools and supports bounded file operations', async t => {
  const f = await fixture(t);
  const listed = await f.rpc('tools/list');
  assert.ok(listed.body.result.tools.some(tool => tool.name === 'find_largest_files'));
  const file = path.join(f.root, 'sample.txt');
  const write = await f.rpc('tools/call', { name: 'write_file', arguments: { path: file, content: 'hello HeavenzFire' } });
  assert.equal(write.body.result.isError, undefined, write.body.result.content?.[0]?.text || 'write_file failed');
  const read = await f.rpc('tools/call', { name: 'read_file', arguments: { path: file } });
  assert.equal(read.body.result.content[0].text, 'hello HeavenzFire');
  const info = await f.rpc('tools/call', { name: 'get_file_info', arguments: { path: file } });
  assert.equal(info.body.result.isError, undefined);
  const dir = path.join(f.root, 'new-folder');
  const created = await f.rpc('tools/call', { name: 'create_directory', arguments: { path: dir } });
  assert.equal(created.body.result.isError, undefined);
  const listing = await f.rpc('tools/call', { name: 'list_directory', arguments: { path: f.root } });
  assert.ok(listing.body.result.content[0].text.includes('sample.txt'));
});

test('blocks traversal outside authorized roots', async t => {
  const f = await fixture(t);
  const target = path.join(f.outside, 'secret.txt');
  await fs.writeFile(target, 'secret');
  const result = await f.rpc('tools/call', { name: 'read_file', arguments: { path: target } });
  assert.equal(result.body.result.isError, true);
});

test('rejects symlinks when the platform permits creating them', async t => {
  const f = await fixture(t);
  const secret = path.join(f.outside, 'secret.txt');
  await fs.writeFile(secret, 'secret');
  const link = path.join(f.root, 'linked.txt');
  try { await fs.symlink(secret, link, 'file'); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) return t.skip('Symlink creation is not permitted in this environment.');
    throw error;
  }
  const result = await f.rpc('tools/call', { name: 'read_file', arguments: { path: link } });
  assert.equal(result.body.result.isError, true);
});

test('rejects oversized file writes', async t => {
  const f = await fixture(t);
  const result = await f.rpc('tools/call', { name: 'write_file', arguments: { path: path.join(f.root, 'large.txt'), content: 'x'.repeat(1024 * 1024 + 1) } });
  assert.equal(result.body.result.isError, true);
});

test('handles MCP notifications without a JSON-RPC response body', async t => {
  const f = await fixture(t);
  const response = await fetch(f.endpoint + '/mcp', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + f.token, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
  });
  assert.equal(response.status, 202);
  assert.equal(await response.text(), '');
});

test('Windows extended-length roots accept equivalent drive paths without widening containment', () => {
  const root = String.raw`\\?\D:\a\_temp\heavenzfire-mcp\authorized`;
  assert.equal(isWithin(root, String.raw`D:\a\_temp\heavenzfire-mcp\authorized\sample.txt`), true);
  assert.equal(isWithin(root, String.raw`D:\a\_temp\heavenzfire-mcp\outside\secret.txt`), false);
  assert.equal(isWithin(root, String.raw`D:\a\_temp\heavenzfire-mcp\authorized-evil\secret.txt`), false);
});
