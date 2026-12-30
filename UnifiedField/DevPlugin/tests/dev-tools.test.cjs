'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.cjs'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'plugin.json'), 'utf8'));
const mcp = JSON.parse(fs.readFileSync(path.join(root, 'mcp.json'), 'utf8'));

test('plugin manifest has matching portable identity and a <=30 character subtitle', () => {
  assert.equal(manifest.name, 'heavenzfire-dev');
  assert.equal(manifest.extensions['com.openai'].interface.displayName, 'HeavenzFire Dev');
  assert.ok(manifest.extensions['com.openai'].interface.shortDescription.length <= 30);
});
test('MCP manifest uses local stdio without secret values or network endpoint', () => {
  const cfg = mcp.mcpServers['heavenzfire-dev'];
  assert.equal(cfg.type, 'stdio');
  assert.equal(cfg.command, 'node');
  assert.ok(cfg.args[0].includes('${PLUGIN_ROOT}'));
  assert.equal(JSON.stringify(mcp).includes('token'), false);
});
test('server exposes the five required operational tool names', () => {
  for (const name of ['hf_dev_launcher_status','hf_dev_ram_gate','hf_dev_brain_infer','hf_dev_receipts','hf_dev_swarm_launch']) assert.ok(server.includes(name));
});
test('RAM gate is evaluated before any Ollama chat request and no model pull exists', () => {
  assert.ok(server.indexOf('const gate = await ramGate();') < server.indexOf("inferEngine({ engine: 'ollama'"));
  assert.doesNotMatch(server, /\/api\/pull|ollama pull|Stop-Process|taskkill/i);
});
test('swarm launch remains fail-closed without a verified dispatch adapter', () => {
  assert.match(server, /NO_VERIFIED_JOB_SCOPED_GITHUB_TOKEN_OR_DISPATCH_ADAPTER/);
  assert.match(server, /dispatchAdapter: 'NOT_CONFIGURED'/);
  assert.match(server, /launched: false/);
  assert.match(server, /invalid_swarm_launch_request/);
});
test('receipts are hash-chained and record separate logical/concurrent/inference/failClosed counts', () => {
  for (const field of ['logical','concurrent','inference','failClosed','runId','shardId','workerId','previousHash','hash']) assert.ok(server.includes(field));
  assert.match(server, /fs\.fsyncSync\(fd\)/);
});
test('stdio protocol returns tools/list and tools/call responses without logging prompts', () => {
  assert.match(server, /msg\.method === 'tools\/list'/);
  assert.match(server, /msg\.method === 'tools\/call'/);
  assert.doesNotMatch(server, /console\.log|process\.stdout\.write\([^)]*prompt/i);
});
test('node syntax check passes', () => {
  const r = spawnSync(process.execPath, ['--check', path.join(root, 'server.cjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('stdio MCP launch request records a fail-closed admission, never a launch', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dev-receipts-'));
  const ledger = path.join(temp, 'receipts.jsonl');
  const request = { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'hf_dev_swarm_launch', arguments: { logicalWorkers: 1, shards: 1, workersPerShard: 1, sourceCommit: 'a'.repeat(40), dispatchApproved: true } } };
  const r = spawnSync(process.execPath, [path.join(root, 'server.cjs')], { input: JSON.stringify(request) + '\n', encoding: 'utf8', env: { ...process.env, HF_DEV_RECEIPT_PATH: ledger } });
  assert.equal(r.status, 0, r.stderr);
  const response = JSON.parse(r.stdout.trim().split('\n').at(-1));
  assert.equal(response.result.structuredContent.status, 'FAIL_CLOSED_NO_DISPATCH');
  assert.equal(response.result.structuredContent.launched, false);
  assert.equal(response.result.structuredContent.concurrent, 0);
  assert.equal(response.result.structuredContent.inference, 0);
  assert.equal(response.result.structuredContent.failClosed, 1);
  assert.equal(fs.readFileSync(ledger, 'utf8').trim().length > 0, true);
  fs.rmSync(temp, { recursive: true, force: true });
});
