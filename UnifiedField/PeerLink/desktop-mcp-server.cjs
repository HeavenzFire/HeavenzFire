'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const PROTOCOL_VERSION = '2025-03-26';
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_REQUEST_BYTES = 2 * 1024 * 1024;
const MAX_WALK_ENTRIES = 10000;
const MAX_WALK_DEPTH = 16;
const WALK_TIMEOUT_MS = 15000;
const MAX_RESULTS = 200;

const tools = [
  { name: 'list_directory', description: 'List immediate, non-symlink entries in an authorized directory.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false } },
  { name: 'read_file', description: 'Read a UTF-8 text file up to 1 MiB.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false } },
  { name: 'get_file_info', description: 'Get metadata for an authorized file or directory.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false } },
  { name: 'find_largest_files', description: 'Find the largest files under an authorized directory. Traversal is bounded.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, required: ['path'], additionalProperties: false } },
  { name: 'search_files', description: 'Search file and directory names under an authorized directory. Traversal is bounded.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, query: { type: 'string', minLength: 1, maxLength: 256 }, limit: { type: 'integer', minimum: 1, maximum: 200 } }, required: ['path', 'query'], additionalProperties: false } },
  { name: 'write_file', description: 'Atomically create or replace a UTF-8 text file up to 1 MiB under an authorized root.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'], additionalProperties: false } },
  { name: 'create_directory', description: 'Create one directory inside an authorized root; its parent must already exist.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false } }
];

function stripExtendedWindowsPrefix(value) {
  const lower = value.toLowerCase();
  if (lower.startsWith('\\\\?\\unc\\')) return '\\\\' + value.slice(8);
  if (lower.startsWith('\\\\?\\')) return value.slice(4);
  return value;
}
function isWithin(root, target) {
  const windows = path.win32.isAbsolute(root) && path.win32.isAbsolute(target);
  const api = windows ? path.win32 : path;
  const normalize = value => windows
    ? api.resolve(stripExtendedWindowsPrefix(value)).toLowerCase()
    : api.resolve(value);
  const relative = api.relative(normalize(root), normalize(target));
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + api.sep) && !api.isAbsolute(relative));
}
function asText(value) {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] };
}
function toolError(error) {
  return { content: [{ type: 'text', text: error && error.message ? error.message : String(error) }], isError: true };
}
function assertObject(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(name + ' must be an object.');
}
async function resolveAuthorized(input, roots, options = {}) {
  if (typeof input !== 'string' || !path.isAbsolute(input)) throw new Error('Use an absolute path.');
  const candidate = path.resolve(input);
  const root = roots.filter(item => isWithin(item, candidate)).sort((a, b) => b.length - a.length)[0];
  if (!root) throw new Error('Path is outside authorized roots.');
  const relative = path.relative(root, candidate);
  const segments = relative ? relative.split(path.sep).filter(Boolean) : [];
  let current = root;
  let finalStat = await fs.lstat(root);
  for (let i = 0; i < segments.length; i += 1) {
    current = path.join(current, segments[i]);
    try { finalStat = await fs.lstat(current); }
    catch (error) {
      if (error.code === 'ENOENT' && options.allowMissingFinal && i === segments.length - 1) {
        const parent = await fs.realpath(path.dirname(current));
        if (!isWithin(root, parent)) throw new Error('Parent directory is outside authorized roots.');
        return { path: current, root, exists: false, parent };
      }
      throw error;
    }
    if (finalStat.isSymbolicLink()) throw new Error('Symbolic links and junctions are not allowed.');
    if (i < segments.length - 1 && !finalStat.isDirectory()) throw new Error('A parent path component is not a directory.');
  }
  const real = await fs.realpath(current);
  if (!isWithin(root, real)) throw new Error('Resolved path is outside authorized roots.');
  finalStat = await fs.lstat(real);
  if (finalStat.isSymbolicLink()) throw new Error('Symbolic links and junctions are not allowed.');
  return { path: real, root, exists: true, stat: finalStat, parent: path.dirname(real) };
}
async function walkFiles(root, visit) {
  const deadline = Date.now() + WALK_TIMEOUT_MS;
  const queue = [{ directory: root, depth: 0 }];
  let visited = 0;
  while (queue.length) {
    if (Date.now() > deadline) throw new Error('Search stopped after the 15-second traversal limit.');
    if (visited >= MAX_WALK_ENTRIES) throw new Error('Search stopped after the 10,000-entry traversal limit.');
    const item = queue.shift();
    let entries;
    try { entries = await fs.readdir(item.directory, { withFileTypes: true }); }
    catch (error) {
      if (['EACCES', 'EPERM', 'ENOENT', 'ENOTDIR'].includes(error.code)) continue;
      throw error;
    }
    for (const entry of entries) {
      if (++visited > MAX_WALK_ENTRIES) throw new Error('Search stopped after the 10,000-entry traversal limit.');
      const fullPath = path.join(item.directory, entry.name);
      let stat;
      try { stat = await fs.lstat(fullPath); }
      catch (error) {
        if (['EACCES', 'EPERM', 'ENOENT'].includes(error.code)) continue;
        throw error;
      }
      if (stat.isSymbolicLink()) continue;
      await visit(fullPath, entry, stat);
      if (stat.isDirectory() && item.depth < MAX_WALK_DEPTH) queue.push({ directory: fullPath, depth: item.depth + 1 });
    }
  }
}
async function invokeTool(name, args, roots) {
  assertObject(args, 'Tool arguments');
  if (name === 'list_directory') {
    const target = await resolveAuthorized(args.path, roots);
    if (!target.stat.isDirectory()) throw new Error('Path is not a directory.');
    const entries = await fs.readdir(target.path, { withFileTypes: true });
    const result = [];
    for (const entry of entries) {
      const fullPath = path.join(target.path, entry.name);
      let stat;
      try { stat = await fs.lstat(fullPath); } catch { continue; }
      if (stat.isSymbolicLink()) continue;
      result.push({ name: entry.name, path: fullPath, type: stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : 'other', size: stat.size, modified: stat.mtime.toISOString() });
    }
    return asText(result);
  }
  if (name === 'read_file') {
    const target = await resolveAuthorized(args.path, roots);
    if (!target.stat.isFile() || target.stat.size > MAX_FILE_BYTES) throw new Error('Not a regular file or file exceeds 1 MiB.');
    const data = await fs.readFile(target.path);
    if (data.includes(0)) throw new Error('Binary files are not supported.');
    let content;
    try { content = new TextDecoder('utf-8', { fatal: true }).decode(data); }
    catch { throw new Error('File is not valid UTF-8 text.'); }
    return asText(content);
  }
  if (name === 'get_file_info') {
    const target = await resolveAuthorized(args.path, roots);
    return asText({ path: target.path, size: target.stat.size, isDirectory: target.stat.isDirectory(), isFile: target.stat.isFile(), modified: target.stat.mtime.toISOString() });
  }
  if (name === 'find_largest_files' || name === 'search_files') {
    const target = await resolveAuthorized(args.path, roots);
    if (!target.stat.isDirectory()) throw new Error('Search root is not a directory.');
    if (name === 'search_files' && (typeof args.query !== 'string' || !args.query.trim() || args.query.length > 256)) throw new Error('query must contain 1 to 256 characters.');
    const limit = Number.isInteger(args.limit) ? Math.max(1, Math.min(name === 'find_largest_files' ? 50 : MAX_RESULTS, args.limit)) : (name === 'find_largest_files' ? 20 : 100);
    const results = [];
    const needle = name === 'search_files' ? args.query.toLocaleLowerCase() : '';
    await walkFiles(target.path, async (fullPath, entry, stat) => {
      if (name === 'find_largest_files' && stat.isFile()) results.push({ path: fullPath, size: stat.size });
      if (name === 'search_files' && entry.name.toLocaleLowerCase().includes(needle)) results.push({ path: fullPath, directory: stat.isDirectory(), size: stat.size });
    });
    if (name === 'find_largest_files') results.sort((a, b) => b.size - a.size);
    return asText(results.slice(0, limit));
  }
  if (name === 'write_file') {
    if (typeof args.content !== 'string') throw new Error('content must be a string.');
    const data = Buffer.from(args.content, 'utf8');
    if (data.length > MAX_FILE_BYTES) throw new Error('Text content exceeds 1 MiB.');
    const target = await resolveAuthorized(args.path, roots, { allowMissingFinal: true });
    if (target.exists && !target.stat.isFile()) throw new Error('Target is not a regular file.');
    const parent = await fs.realpath(path.dirname(target.path));
    if (!isWithin(target.root, parent)) throw new Error('Parent directory is outside authorized roots.');
    const temporary = path.join(parent, '.' + path.basename(target.path) + '.hf-' + crypto.randomBytes(12).toString('hex') + '.tmp');
    let handle;
    try {
      handle = await fs.open(temporary, 'wx', 0o600);
      await handle.writeFile(data);
      await handle.sync();
      await handle.close();
      handle = null;
      if (!isWithin(target.root, await fs.realpath(parent))) throw new Error('Parent directory changed outside the authorized root during write.');
      try {
        const current = await fs.lstat(target.path);
        if (current.isSymbolicLink() || !current.isFile()) throw new Error('Target changed to a non-regular file during write.');
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      await fs.rename(temporary, target.path);
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      await fs.unlink(temporary).catch(() => {});
      throw error;
    }
    return asText({ written: target.path, bytes: data.length });
  }
  if (name === 'create_directory') {
    const target = await resolveAuthorized(args.path, roots, { allowMissingFinal: true });
    if (target.exists) throw new Error('Target already exists.');
    await fs.mkdir(target.path);
    const created = await fs.lstat(target.path);
    if (!created.isDirectory() || created.isSymbolicLink()) throw new Error('Created path is not a safe directory.');
    return asText({ created: target.path });
  }
  throw new Error('Unknown tool: ' + String(name));
}
async function readJsonBody(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > MAX_REQUEST_BYTES) throw new Error('Request body exceeds 2 MiB.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new Error('Request body must be valid JSON.'); }
}
function sendJson(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  response.end(body === null ? '' : JSON.stringify(body));
}
async function createBridgeServer(options = {}) {
  const token = options.token || process.env.HF_DESKTOP_MCP_TOKEN || '';
  if (typeof token !== 'string' || Buffer.byteLength(token) < 32) throw new Error('Set HF_DESKTOP_MCP_TOKEN to a random secret of at least 32 characters.');
  const configuredRoots = options.roots || (process.env.HF_DESKTOP_ROOTS || [
    path.join(process.env.USERPROFILE || process.env.HOME || '.', 'Downloads'),
    path.join(process.env.USERPROFILE || process.env.HOME || '.', 'Documents'),
    path.join(process.env.USERPROFILE || process.env.HOME || '.', 'Desktop')
  ].join(path.delimiter)).split(path.delimiter);
  const roots = [];
  for (const item of configuredRoots) {
    try {
      const real = await fs.realpath(item);
      if ((await fs.stat(real)).isDirectory() && !roots.includes(real)) roots.push(real);
    } catch {}
  }
  if (!roots.length) throw new Error('No valid authorized folders found.');
  const server = http.createServer(async (request, response) => {
    if (request.url === '/health' && request.method === 'GET') return sendJson(response, 200, { ok: true, service: 'heavenzfire-desktop-mcp', transport: 'streamable-http' });
    if (request.url !== '/mcp') return sendJson(response, 404, { error: 'not_found' });
    if (request.method !== 'POST') return sendJson(response, 405, { error: 'post_required' });
    const contentType = String(request.headers['content-type'] || '').toLowerCase();
    const accept = String(request.headers.accept || '');
    if (!contentType.includes('application/json')) return sendJson(response, 415, { error: 'application_json_required' });
    if (!accept.includes('application/json') && !accept.includes('text/event-stream')) return sendJson(response, 406, { error: 'unsupported_accept' });
    const authorization = String(request.headers.authorization || '');
    const supplied = Buffer.from(authorization.startsWith('Bearer ') ? authorization.slice(7) : '');
    const expected = Buffer.from(token);
    if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return sendJson(response, 401, { error: 'unauthorized' });
    let message;
    try { message = await readJsonBody(request); }
    catch (error) { return sendJson(response, 400, { error: error.message }); }
    if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return sendJson(response, 400, { jsonrpc: '2.0', id: message && message.id !== undefined ? message.id : null, error: { code: -32600, message: 'Invalid JSON-RPC request.' } });
    }
    const hasId = Object.prototype.hasOwnProperty.call(message, 'id');
    const id = hasId ? message.id : null;
    if (!hasId && message.method.startsWith('notifications/')) return sendJson(response, 202, null);
    try {
      let result;
      if (message.method === 'initialize') {
        const requested = message.params && message.params.protocolVersion;
        result = { protocolVersion: requested === PROTOCOL_VERSION ? requested : PROTOCOL_VERSION, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'heavenzfire-desktop', version: '0.2.0' }, instructions: 'File operations are restricted to configured authorized roots. Symlinks are rejected; recursive searches are bounded.' };
      } else if (message.method === 'ping') result = {};
      else if (message.method === 'tools/list') result = { tools };
      else if (message.method === 'tools/call') {
        const params = message.params || {};
        try { result = await invokeTool(params.name, params.arguments || {}, roots); }
        catch (error) { result = toolError(error); }
      } else if (message.method.startsWith('notifications/')) return sendJson(response, 202, null);
      else return sendJson(response, 200, { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found.' } });
      if (!hasId) return sendJson(response, 202, null);
      return sendJson(response, 200, { jsonrpc: '2.0', id, result });
    } catch {
      return sendJson(response, 200, { jsonrpc: '2.0', id, error: { code: -32603, message: 'Internal error.' } });
    }
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;
  return { server, roots, tools };
}
async function main() {
  const port = Number(process.env.HF_DESKTOP_MCP_PORT || 18991);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('HF_DESKTOP_MCP_PORT must be between 0 and 65535.');
  const { server, roots } = await createBridgeServer();
  server.listen(port, '127.0.0.1', () => {
    const address = server.address();
    process.stdout.write(JSON.stringify({ ready: true, host: '127.0.0.1', port: address.port, roots, transport: 'streamable-http' }) + '\n');
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
if (require.main === module) {
  main().catch(error => { process.stderr.write((error.stack || error.message || String(error)) + '\n'); process.exit(1); });
}
module.exports = { createBridgeServer, invokeTool, resolveAuthorized, isWithin, tools, PROTOCOL_VERSION };
