'use strict';

const MAX_BODY_BYTES = 64 * 1024;

const tools = [
  { name: 'browser_create_session', description: 'Create an isolated browser session with an exact-origin allowlist.', inputSchema: { type: 'object', properties: { allowedOrigins: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'string' } }, startUrl: { type: 'string' } }, required: ['allowedOrigins'], additionalProperties: false } },
  { name: 'browser_list_sessions', description: 'List active browser sessions.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'browser_close_session', description: 'Close a browser session and discard its isolated context.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'], additionalProperties: false } },
  { name: 'browser_navigate', description: 'Navigate a session to an allowlisted URL.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, url: { type: 'string' } }, required: ['sessionId', 'url'], additionalProperties: false } },
  { name: 'browser_click', description: 'Click the first element matching a Playwright selector.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, selector: { type: 'string' } }, required: ['sessionId', 'selector'], additionalProperties: false } },
  { name: 'browser_fill', description: 'Fill an input matching a Playwright selector.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, selector: { type: 'string' }, value: { type: 'string' } }, required: ['sessionId', 'selector', 'value'], additionalProperties: false } },
  { name: 'browser_press', description: 'Press a keyboard key on an element matching a Playwright selector.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, selector: { type: 'string' }, key: { type: 'string' } }, required: ['sessionId', 'selector', 'key'], additionalProperties: false } },
  { name: 'browser_scroll', description: 'Scroll the current page.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, deltaX: { type: 'number' }, deltaY: { type: 'number' } }, required: ['sessionId'], additionalProperties: false } },
  { name: 'browser_back', description: 'Navigate backward in browser history.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'], additionalProperties: false } },
  { name: 'browser_forward', description: 'Navigate forward in browser history.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'], additionalProperties: false } },
  { name: 'browser_reload', description: 'Reload the current page.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'], additionalProperties: false } },
  { name: 'browser_snapshot', description: 'Return the current URL, title, and visible page text.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'], additionalProperties: false } },
  { name: 'browser_screenshot', description: 'Capture the current browser viewport as a JPEG image.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'], additionalProperties: false } }
];

function json(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('Request body exceeds 64 KiB.'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }); }
}

function textResult(value) {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

function validateToolArguments(schema, args) {
  if (!schema || schema.type !== 'object' || !args || typeof args !== 'object' || Array.isArray(args)) {
    throw Object.assign(new Error('Tool arguments must match the declared object manifest.'), { code: -32602 });
  }
  for (const key of schema.required || []) {
    if (!Object.prototype.hasOwnProperty.call(args, key)) {
      throw Object.assign(new Error('Missing required tool argument: ' + key), { code: -32602 });
    }
  }
  if (schema.additionalProperties === false) {
    for (const key of Object.keys(args)) {
      if (!Object.prototype.hasOwnProperty.call(schema.properties || {}, key)) {
        throw Object.assign(new Error('Undeclared tool argument: ' + key), { code: -32602 });
      }
    }
  }
  for (const [key, value] of Object.entries(args)) {
    const rule = (schema.properties || {})[key];
    if (!rule) continue;
    if (rule.type === 'string' && typeof value !== 'string') throw Object.assign(new Error('Tool argument ' + key + ' must be a string.'), { code: -32602 });
    if (rule.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) throw Object.assign(new Error('Tool argument ' + key + ' must be a finite number.'), { code: -32602 });
    if (rule.type === 'array') {
      if (!Array.isArray(value) || (rule.minItems !== undefined && value.length < rule.minItems) || (rule.maxItems !== undefined && value.length > rule.maxItems)) {
        throw Object.assign(new Error('Tool argument ' + key + ' must match the declared array bounds.'), { code: -32602 });
      }
      if (rule.items?.type === 'string' && value.some(item => typeof item !== 'string')) throw Object.assign(new Error('Tool argument ' + key + ' must contain only strings.'), { code: -32602 });
    }
  }
}

function tool_content_fallback(result) {
  if (result && Array.isArray(result.content) && result.content.length) return result.content;
  const value = result && Object.prototype.hasOwnProperty.call(result, 'structuredContent')
    ? result.structuredContent : result;
  return [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value ?? {}) }];
}

function normalizeToolResult(result) {
  const normalized = result && typeof result === 'object' && !Array.isArray(result)
    ? { ...result } : { structuredContent: result };
  normalized.content = tool_content_fallback(normalized);
  return normalized;
}

async function callTool(name, args, api) {
  const manifest = tools.find(tool => tool.name === name);
  if (!manifest) throw Object.assign(new Error('Tool invocation denied: no manifest for ' + String(name)), { code: -32602 });
  const a = args || {};
  validateToolArguments(manifest.inputSchema, a);
  switch (name) {
    case 'browser_create_session': {
      const session = await api.createSession(a);
      return textResult({ session: api.safeSession(session) });
    }
    case 'browser_list_sessions':
      return textResult({ sessions: api.listSessions() });
    case 'browser_close_session': {
      const session = api.getSession(a.sessionId);
      await api.closeSession(session);
      return textResult({ closed: true, id: session.id });
    }
    case 'browser_navigate':
    case 'browser_click':
    case 'browser_fill':
    case 'browser_press':
    case 'browser_scroll':
    case 'browser_back':
    case 'browser_forward':
    case 'browser_reload':
    case 'browser_snapshot':
    case 'browser_screenshot': {
      const session = api.getSession(a.sessionId);
      const type = name.slice('browser_'.length);
      const action = { ...a, type };
      delete action.sessionId;
      const result = await api.perform(session, action);
      if (type === 'screenshot') return { content: [{ type: 'image', data: result.base64, mimeType: result.mimeType }, { type: 'text', text: JSON.stringify({ url: result.url, title: result.title }) }] };
      return textResult(result);
    }
    default:
      throw Object.assign(new Error('Unknown tool: ' + name), { code: -32602 });
  }
}

async function handleMcp(req, res, api) {
  if (req.method !== 'POST') {
    res.writeHead(405, { allow: 'POST', 'cache-control': 'no-store' });
    return res.end();
  }
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType.includes('application/json')) return json(res, 415, { error: 'Content-Type must be application/json.' });
  let message;
  try { message = await readBody(req); }
  catch (error) { return json(res, error.status || 400, { error: error.message }); }
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return json(res, 400, { jsonrpc: '2.0', id: message && message.id !== undefined ? message.id : null, error: { code: -32600, message: 'Invalid JSON-RPC request.' } });
  const hasId = Object.prototype.hasOwnProperty.call(message, 'id');
  if (!hasId && message.method.startsWith('notifications/')) {
    res.writeHead(202, { 'cache-control': 'no-store' });
    return res.end();
  }
  const reply = (result) => json(res, 200, { jsonrpc: '2.0', id: message.id, result });
  const fail = (code, error) => json(res, 200, { jsonrpc: '2.0', id: message.id, error: { code, message: error.message || String(error) } });
  try {
    switch (message.method) {
      case 'initialize':
        return reply({ protocolVersion: '2025-03-26', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'heavenzfire-browser-platform', version: '0.2.0' } });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools });
      case 'tools/call': {
        const params = message.params || {};
        if (typeof params.name !== 'string') return fail(-32602, new Error('tools/call requires params.name.'));
        try {
          const result = normalizeToolResult(await callTool(params.name, params.arguments || {}, api));
          return reply(result);
        } catch (error) {
          return reply({ ...textResult({ error: error.message || 'Tool execution failed.' }), isError: true });
        }
      }
      default:
        return fail(-32601, new Error('Method not found: ' + message.method));
    }
  } catch (error) {
    return fail(error.code || -32603, error);
  }
}

module.exports = { handleMcp, tools, callTool, normalizeToolResult, tool_content_fallback, validateToolArguments };
