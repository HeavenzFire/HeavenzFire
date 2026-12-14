'use strict';

// Stateless MCP Streamable HTTP server for the user's own Windows workstation.
// Node 18+. No third-party runtime dependencies. Protect with a high-entropy bearer token.
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const HOST = process.env.HF_MCP_HOST || '127.0.0.1';
const PORT = Number(process.env.HF_MCP_PORT || 18888);
const TOKEN = process.env.HF_MCP_TOKEN || '';
const ROOT = path.resolve(process.env.HF_MCP_ROOT || path.join(__dirname, '..', '..'));
const MAX_BODY = 1024 * 1024;
const PROTOCOL = '2025-03-26';
const TOOLS = [
  { name: 'heavenzfire_status', description: 'Check the local HeavenzFire bridge and MCP service health.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'list_files', description: 'List files and folders inside the authorized workstation root. Supply a relative path; empty means the root.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'read_file', description: 'Read a UTF-8 text file inside the authorized workstation root (maximum 1 MiB).', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'write_file', description: 'Write UTF-8 text to a file inside the authorized workstation root. Creates parent folders. This changes workstation files.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path','content'], additionalProperties: false }, annotations: { destructiveHint: true } },
  { name: 'run_command', description: 'Run PowerShell as the logged-in user only when the local launcher was started with -EnableShell. This is privileged arbitrary command execution.', inputSchema: { type: 'object', properties: { command: { type: 'string' }, cwd: { type: 'string' } }, required: ['command'], additionalProperties: false }, annotations: { destructiveHint: true, openWorldHint: true } }
];

function reply(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': 'https://chatgpt.com', 'access-control-allow-headers': 'authorization, content-type, mcp-session-id, mcp-protocol-version', 'access-control-allow-methods': 'POST, GET, DELETE, OPTIONS', ...headers });
  res.end(JSON.stringify(body));
}
function rpcError(id, code, message) { return { jsonrpc: '2.0', id: id ?? null, error: { code, message } }; }
function rpcResult(id, result) { return { jsonrpc: '2.0', id, result }; }
function auth(req) {
  const supplied = String(req.headers.authorization || '').match(/^Bearer (.+)$/i)?.[1] || '';
  const suppliedBytes = Buffer.from(supplied);
  const tokenBytes = Buffer.from(TOKEN);
  if (!TOKEN || suppliedBytes.length !== tokenBytes.length) return false;
  return crypto.timingSafeEqual(suppliedBytes, tokenBytes);
}
async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > MAX_BODY) throw new Error('request_too_large');
    chunks.push(bytes);
  }
  return JSON.parse(Buffer.concat(chunks, size).toString('utf8') || '{}');
}
function safePath(relative) {
  if (typeof relative !== 'string' || !relative.trim()) throw new Error('path_required');
  const target = path.resolve(ROOT, relative);
  const rel = path.relative(ROOT, target);
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) throw new Error('path_outside_authorized_root');
  return target;
}
function assertInsideRoot(rootReal, candidateReal) {
  const relative = path.relative(rootReal, candidateReal);
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('symlink_outside_authorized_root');
  }
}
async function assertSafeExistingParent(target) {
  const rootReal = await fs.realpath(ROOT);
  let parent = path.dirname(target);
  while (true) {
    try {
      assertInsideRoot(rootReal, await fs.realpath(parent));
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const next = path.dirname(parent);
      if (next === parent) throw error;
      parent = next;
    }
  }
}
async function realSafePath(relative, allowMissing = false) {
  const target = safePath(relative);
  const checked = allowMissing ? path.dirname(target) : target;
  const real = await fs.realpath(checked);
  assertInsideRoot(await fs.realpath(ROOT), real);
  return target;
}
async function callTool(name, args) {
  if (name === 'heavenzfire_status') {
    const checks = {};
    for (const [key, url] of Object.entries({ peerlink: 'http://127.0.0.1:18990/health', orchestrator: 'http://127.0.0.1:18797/health' })) {
      try { const r = await fetch(url, { signal: AbortSignal.timeout(2000) }); checks[key] = r.ok ? await r.json() : { ok: false, status: r.status }; }
      catch { checks[key] = { ok: false, reachable: false }; }
    }
    return { mcp: 'online', services: checks };
  }
  if (name === 'list_files') {
    const target = args.path ? safePath(args.path) : ROOT;
    await realSafePath(args.path || '.');
    const entries = await fs.readdir(target, { withFileTypes: true });
    return entries.slice(0, 500).map(e => ({ name: e.name, type: e.isDirectory() ? 'directory' : e.isFile() ? 'file' : 'other' }));
  }
  if (name === 'read_file') {
    const target = await realSafePath(args.path);
    const stat = await fs.stat(target);
    if (!stat.isFile() || stat.size > MAX_BODY || stat.nlink > 1) throw new Error('file_not_regular_over_1MiB_or_hardlinked');
    return { path: args.path, content: await fs.readFile(target, 'utf8') };
  }
  if (name === 'write_file') {
    if (typeof args.content !== 'string' || Buffer.byteLength(args.content) > MAX_BODY) throw new Error('content_over_1MiB');
    const target = safePath(args.path);
    // Validate the nearest existing ancestor before mkdir: recursive mkdir follows
    // directory symlinks/junctions and could otherwise create directories outside ROOT.
    await assertSafeExistingParent(target);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await realSafePath(path.relative(ROOT, target), true);
    try {
      const targetReal = await fs.realpath(target);
      const rootReal = await fs.realpath(ROOT);
      const targetRel = path.relative(rootReal, targetReal);
      if (targetRel === '..' || targetRel.startsWith('..' + path.sep) || path.isAbsolute(targetRel)) throw new Error('symlink_outside_authorized_root');
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    try {
      const existing = await fs.lstat(target);
      if (existing.isSymbolicLink() || existing.nlink > 1) throw new Error('unsafe_existing_file_link');
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    await fs.writeFile(target, args.content, { encoding: 'utf8', flag: 'w' });
    return { written: true, path: args.path, bytes: Buffer.byteLength(args.content) };
  }
  if (name === 'run_command') {
    if (process.env.HF_MCP_ENABLE_SHELL !== '1') throw new Error('shell_disabled_enable_with_local_launcher_switch');
    if (typeof args.command !== 'string' || !args.command.trim() || args.command.length > 12000) throw new Error('invalid_command');
    const cwd = args.cwd ? await realSafePath(args.cwd) : ROOT;
    const result = await new Promise(resolve => {
      const child = spawn('powershell.exe', ['-NoLogo','-NoProfile','-NonInteractive','-Command', args.command], { cwd, windowsHide: true, env: process.env });
      let stdout = '', stderr = '', capped = false;
      const append = (current, chunk) => {
        const next = current + chunk.toString('utf8');
        if (Buffer.byteLength(next) > MAX_BODY) { capped = true; return next.slice(0, MAX_BODY); }
        return next;
      };
      child.stdout.on('data', c => { stdout = append(stdout, c); });
      child.stderr.on('data', c => { stderr = append(stderr, c); });
      const timer = setTimeout(() => child.kill(), 60000);
      child.on('close', code => { clearTimeout(timer); resolve({ exit_code: code, stdout, stderr, output_truncated: capped }); });
      child.on('error', e => { clearTimeout(timer); resolve({ exit_code: -1, stdout, stderr: String(e.message) }); });
    });
    return result;
  }
  throw new Error('unknown_tool');
}
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return reply(res, 204, {});
  if (req.method === 'GET' && req.url === '/health') return reply(res, 200, { ok: true, service: 'heavenzfire-mcp', protocol: PROTOCOL });
  if (req.method !== 'POST' || req.url !== '/mcp') return reply(res, 404, { error: 'not_found' });
  if (!auth(req)) return reply(res, 401, { error: 'unauthorized' }, { 'www-authenticate': 'Bearer' });
  let msg;
  try { msg = await body(req); } catch (e) { return reply(res, 400, { error: e.message }); }
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return reply(res, 400, rpcError(msg?.id, -32600, 'Invalid JSON-RPC request'));
  if (msg.method === 'notifications/initialized' || msg.method === 'notifications/cancelled') return res.writeHead(202).end();
  if (msg.method === 'initialize') return reply(res, 200, rpcResult(msg.id, { protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'heavenzfire-workstation', version: '0.1.0' }, instructions: "Authenticated access to the configured workstation root. File operations stay within that root. PowerShell execution is disabled unless the local launcher is explicitly started with -EnableShell." }));
  if (msg.method === 'ping') return reply(res, 200, rpcResult(msg.id, {}));
  if (msg.method === 'tools/list') return reply(res, 200, rpcResult(msg.id, { tools: TOOLS }));
  if (msg.method === 'tools/call') {
    try {
      const result = await callTool(msg.params?.name, msg.params?.arguments || {});
      return reply(res, 200, rpcResult(msg.id, { content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result) }], structuredContent: result, isError: false }));
    } catch (e) {
      return reply(res, 200, rpcResult(msg.id, { content: [{ type: 'text', text: String(e.message || e) }], isError: true }));
    }
  }
  return reply(res, 200, rpcError(msg.id, -32601, 'Method not found'));
});
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('HF_MCP_PORT_invalid');
if (!['127.0.0.1','::1','localhost'].includes(HOST)) throw new Error('MCP_server_must_bind_loopback');
if (TOKEN.length < 40) throw new Error('Set HF_MCP_TOKEN to a random secret of at least 40 characters');
server.listen(PORT, HOST, () => process.stdout.write(JSON.stringify({ event: 'mcp_ready', host: HOST, port: PORT }) + '\n'));
process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
