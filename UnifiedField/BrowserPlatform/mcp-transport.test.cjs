'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const { handleMcp, tools, callTool, normalizeToolResult, tool_content_fallback } = require('./mcp-transport.cjs');

function request(message) {
  const req = new PassThrough();
  req.method = 'POST';
  req.headers = { 'content-type': 'application/json' };
  req.end(JSON.stringify(message));
  return req;
}

function response() {
  return {
    headers: {},
    writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); },
    end(body = '') { this.body = body; },
    json() { return JSON.parse(this.body); }
  };
}

function api() {
  const session = { id: 'session-1', page: { url: () => 'https://example.com' }, context: { close: async () => {} } };
  return {
    session,
    createSession: async input => ({ ...session, input }),
    getSession: id => { if (id !== session.id) throw new Error('Browser session not found.'); return session; },
    listSessions: () => [{ id: session.id }],
    safeSession: value => ({ id: value.id }),
    closeSession: async () => {},
    perform: async (_session, action) => action.type === 'screenshot'
      ? { base64: 'aGVsbG8=', mimeType: 'image/jpeg', url: 'https://example.com', title: 'Example' }
      : { type: action.type, url: 'https://example.com' }
  };
}

test('advertises browser tools and initializes as a stateless MCP server', async () => {
  assert.equal(tools.length, 13);
  const res = response();
  await handleMcp(request({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }), res, api());
  const body = res.json();
  assert.equal(res.status, 200);
  assert.equal(body.result.serverInfo.name, 'heavenzfire-browser-platform');
  assert.equal(body.result.protocolVersion, '2025-03-26');
});

test('lists tools and dispatches a browser navigation call', async () => {
  const list = response();
  await handleMcp(request({ jsonrpc: '2.0', id: 2, method: 'tools/list' }), list, api());
  assert.equal(list.json().result.tools.length, 13);

  const call = response();
  await handleMcp(request({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'browser_navigate', arguments: { sessionId: 'session-1', url: 'https://example.com' } } }), call, api());
  assert.deepEqual(JSON.parse(call.json().result.content[0].text), { type: 'navigate', url: 'https://example.com' });
});

test('returns screenshots as MCP image content', async () => {
  const res = response();
  await handleMcp(request({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'browser_screenshot', arguments: { sessionId: 'session-1' } } }), res, api());
  assert.equal(res.json().result.content[0].type, 'image');
  assert.equal(res.json().result.content[0].mimeType, 'image/jpeg');
});

test('handles notifications without a JSON-RPC response', async () => {
  const req = request({ jsonrpc: '2.0', method: 'notifications/initialized' });
  const res = response();
  await handleMcp(req, res, api());
  assert.equal(res.status, 202);
  assert.equal(res.body, '');
});

test('rejects non-POST transport requests', async () => {
  const req = request({ jsonrpc: '2.0', id: 1, method: 'ping' });
  req.method = 'GET';
  const res = response();
  await handleMcp(req, res, api());
  assert.equal(res.status, 405);
});


test('tool invocation requires a declared manifest and validates its argument schema', async () => {
  await assert.rejects(callTool('adapter_run', {}, api()), /no manifest/);
  await assert.rejects(callTool('browser_list_sessions', { unexpected: true }, api()), /Undeclared tool argument/);
  await assert.rejects(callTool('browser_navigate', { sessionId: 7, url: 'https://example.com' }, api()), /must be a string/);
});

test('normalizeToolResult preserves valid content and supplies tool_content_fallback', () => {
  const imageResult = { content: [{ type: 'image', data: 'aGVsbG8=', mimeType: 'image/jpeg' }] };
  assert.deepEqual(normalizeToolResult(imageResult).content, imageResult.content);
  assert.deepEqual(tool_content_fallback({ structuredContent: { ok: true } }), [
    { type: 'text', text: '{"ok":true}' }
  ]);
  assert.deepEqual(normalizeToolResult('plain result'), {
    structuredContent: 'plain result',
    content: [{ type: 'text', text: 'plain result' }]
  });
});
