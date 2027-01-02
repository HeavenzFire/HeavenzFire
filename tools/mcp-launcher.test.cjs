'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createLaunchPlan, forwardMcpMessage, isPlaceholder, versionAtLeast } = require('./mcp-launcher.cjs');
const ROOT = path.resolve(__dirname, '..');

test('Node version gate accepts 20.18+ and rejects unsupported runtimes', () => {
  assert.equal(versionAtLeast('20.18.0'), true);
  assert.equal(versionAtLeast('22.0.0'), true);
  assert.equal(versionAtLeast('20.17.9'), false);
  assert.equal(versionAtLeast('18.20.0'), false);
  assert.equal(versionAtLeast('not-a-version'), false);
});
test('unresolved Gemini environment placeholders are treated as unset', () => {
  assert.equal(isPlaceholder('${HF_EXTENSION_ID}'), true);
  assert.equal(isPlaceholder('${not a variable}'), false);
  const plan = createLaunchPlan('knowledge', { root: ROOT, env: { HEAVENZFIRE_CORPUS_ROOT: '${HEAVENZFIRE_CORPUS_ROOT}' }, platform: 'linux', nodeVersion: '22.0.0' });
  assert.equal(plan.env.HEAVENZFIRE_CORPUS_ROOT, path.join(ROOT, 'knowledge_corpus'));
});
test('Knowledge MCP pins repository cwd, defaults to local-only and strips unrelated credentials', () => {
  const plan = createLaunchPlan('knowledge', {
    root: ROOT, platform: 'win32', nodeVersion: '22.0.0',
    env: { GEMINI_API_KEY: 'not-forwarded', HF_BRIDGE_TOKEN: 'not-forwarded', HF_PYTHON_COMMAND: 'C:\\Python\\python.exe', HEAVENZFIRE_CLOUD_FALLBACK: '${HEAVENZFIRE_CLOUD_FALLBACK}' }
  });
  assert.equal(plan.command, 'C:\\Python\\python.exe');
  assert.deepEqual(plan.args, ['-m', 'capability_independence.knowledge_mcp']);
  assert.equal(plan.cwd, ROOT);
  assert.equal(plan.env.HEAVENZFIRE_CLOUD_FALLBACK, '0');
  assert.equal(plan.env.GEMINI_API_KEY, undefined);
  assert.equal(plan.env.HF_BRIDGE_TOKEN, undefined);
  assert.equal(plan.env.QDRANT_URL, 'http://127.0.0.1:6333');
  assert.equal(plan.env.LLAMA_BASE_URL, 'http://127.0.0.1:8080');
});
test('Knowledge MCP passes the cloud key only after explicit opt-in', () => {
  assert.throws(() => createLaunchPlan('knowledge', { root: ROOT, platform: 'linux', nodeVersion: '22.0.0', env: { HEAVENZFIRE_CLOUD_FALLBACK: '1' } }), error => error.code === 'GEMINI_KEY_REQUIRED');
  const plan = createLaunchPlan('knowledge', { root: ROOT, platform: 'linux', nodeVersion: '22.0.0', env: { HEAVENZFIRE_CLOUD_FALLBACK: '1', GEMINI_API_KEY: 'owner-provided-test-value' } });
  assert.equal(plan.env.HEAVENZFIRE_CLOUD_FALLBACK, '1');
  assert.equal(plan.env.GEMINI_API_KEY, 'owner-provided-test-value');
});
test('BrowserBridge launcher fails closed until owner pairing values are present', () => {
  assert.throws(() => createLaunchPlan('browser', {
    root: ROOT, nodeVersion: '22.0.0', env: { HF_EXTENSION_ID: '${HF_EXTENSION_ID}', HF_BRIDGE_TOKEN: '${HF_BRIDGE_TOKEN}' }
  }), error => error.code === 'BROWSER_PAIRING_REQUIRED' && !error.message.includes('${HF_BRIDGE_TOKEN}'));
});
test('BrowserBridge plan keeps pairing value out of arguments and requires loopback CDP', () => {
  const token = Buffer.alloc(40, 't').toString('hex');
  const plan = createLaunchPlan('browser', {
    root: ROOT, nodeVersion: '22.0.0',
    env: { HF_EXTENSION_ID: 'a'.repeat(32), HF_BRIDGE_TOKEN: token, HF_BRIDGE_PORT: '${HF_BRIDGE_PORT}', HF_CDP_ENDPOINT: '${HF_CDP_ENDPOINT}', GEMINI_API_KEY: 'not-forwarded' }
  });
  assert.equal(plan.env.HF_BRIDGE_PORT, '18796');
  assert.equal(plan.env.HF_BRIDGE_TOKEN, token);
  assert.equal(plan.args.includes(token), false);
  assert.equal(plan.env.GEMINI_API_KEY, undefined);
  assert.equal(plan.env.HF_CDP_ENDPOINT, 'http://127.0.0.1:9222/json/version');
  assert.throws(() => createLaunchPlan('browser', {
    nodeVersion: '22.0.0', env: { HF_EXTENSION_ID: 'a'.repeat(32), HF_BRIDGE_TOKEN: token, HF_CDP_ENDPOINT: 'https://example.test/json/version' }
  }), error => error.code === 'CDP_ENDPOINT_NOT_LOOPBACK');
});
test('BrowserPlatform is pinned to loopback local mode and strips unrelated credentials', () => {
  const plan = createLaunchPlan('browser-platform', {
    root: ROOT, nodeVersion: '22.0.0',
    env: { HF_BROWSER_MODE: 'online', HF_BROWSER_HOST: '0.0.0.0', HF_BROWSER_TOKEN: 'not-forwarded', GEMINI_API_KEY: 'not-forwarded' }
  });
  assert.equal(plan.baseUrl, 'http://127.0.0.1:18889');
  assert.equal(plan.env.HF_BROWSER_MODE, 'local');
  assert.equal(plan.env.HF_BROWSER_HOST, '127.0.0.1');
  assert.equal(plan.env.HF_BROWSER_TOKEN, undefined);
  assert.equal(plan.env.GEMINI_API_KEY, undefined);
});
test('unknown server names, invalid ports and unsupported Node versions fail closed', () => {
  assert.throws(() => createLaunchPlan('unknown', { nodeVersion: '22.0.0', env: {} }), error => error.code === 'SERVER_UNKNOWN');
  assert.throws(() => createLaunchPlan('browser-platform', { nodeVersion: '22.0.0', env: { HF_BROWSER_PORT: '70000' } }), error => error.code === 'PORT_INVALID');
  assert.throws(() => createLaunchPlan('knowledge', { nodeVersion: '18.20.0', env: {} }), error => error.code === 'NODE_VERSION_UNSUPPORTED');
});
test('BrowserPlatform stdio proxy forwards JSON-RPC and preserves request IDs', async () => {
  const calls = [];
  const response = await forwardMcpMessage('http://127.0.0.1:18889/mcp', { jsonrpc: '2.0', id: 9, method: 'tools/list', params: {} }, async (url, options) => {
    calls.push({ url, options });
    return { status: 200, ok: true, text: async () => JSON.stringify({ jsonrpc: '2.0', id: 9, result: { tools: [] } }) };
  });
  assert.equal(response.id, 9);
  assert.deepEqual(response.result.tools, []);
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers['content-type'], 'application/json');
});
test('BrowserPlatform stdio proxy suppresses responses to notifications', async () => {
  const response = await forwardMcpMessage('http://127.0.0.1:18889/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, async () => ({ status: 202, ok: true, text: async () => '' }));
  assert.equal(response, null);
});
test('Gemini project settings expose all three first-party launcher entrypoints', () => {
  const settings = JSON.parse(fs.readFileSync(path.join(ROOT, '.gemini', 'settings.json'), 'utf8'));
  const servers = settings.mcpServers;
  assert.deepEqual(servers['heavenzfire-knowledge'].args, ['tools/mcp-launcher.cjs', 'knowledge']);
  assert.deepEqual(servers['heavenzfire-browser'].args, ['tools/mcp-launcher.cjs', 'browser']);
  assert.deepEqual(servers['heavenzfire-browser-platform'].args, ['tools/mcp-launcher.cjs', 'browser-platform']);
  assert.equal(servers['heavenzfire-knowledge'].cwd, '.');
  assert.equal(servers['heavenzfire-browser'].cwd, '.');
  assert.equal(servers['heavenzfire-browser-platform'].cwd, '.');
  assert.deepEqual(settings.mcp.allowed, ['heavenzfire-knowledge', 'heavenzfire-browser', 'heavenzfire-browser-platform']);
  assert.equal(Object.hasOwn(servers['heavenzfire-knowledge'].env || {}, 'GEMINI_API_KEY'), false);
});
