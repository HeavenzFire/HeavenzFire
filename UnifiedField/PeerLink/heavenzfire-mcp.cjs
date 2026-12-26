'use strict';

// Stateless MCP Streamable HTTP server for the user's own Windows workstation.
// Node 18+. No third-party runtime dependencies. Protect with a high-entropy bearer token.
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const HOST = process.env.HF_MCP_HOST || '127.0.0.1';
const PORT = Number(process.env.HF_MCP_PORT || 18888);
const TOKEN = process.env.HF_MCP_TOKEN || '';
const ROOT = path.resolve(process.env.HF_MCP_ROOT || path.join(__dirname, '..', '..'));
const MAX_BODY = 1024 * 1024;
const MAX_WALK_ENTRIES = 10000;
const MAX_WALK_DEPTH = 16;
const WALK_TIMEOUT_MS = 15000;
const MAX_RESULTS = 200;
const PROTOCOL = '2025-03-26';
const TOOLS = [
  { name: 'heavenzfire_status', description: 'Check the local HeavenzFire bridge and MCP service health.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'list_files', description: 'List files and folders inside the authorized workstation root. Supply a relative path; empty means the root.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'list_directory', description: 'List immediate, non-symlink entries with size and modification time inside the authorized root.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'get_file_info', description: 'Get metadata for a regular file or directory inside the authorized root.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'find_largest_files', description: 'Find the largest files beneath an authorized directory; traversal is bounded to 10,000 entries, depth 16, and 15 seconds.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, required: ['path'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'search_files', description: 'Search file and directory names beneath an authorized directory; traversal is bounded to 10,000 entries, depth 16, and 15 seconds.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, query: { type: 'string', minLength: 1, maxLength: 256 }, limit: { type: 'integer', minimum: 1, maximum: 200 } }, required: ['path', 'query'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'create_directory', description: 'Create one directory under the authorized repository root. Requires an attached non-main Git branch; parent must already exist.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false }, annotations: { destructiveHint: true } },
  { name: 'read_file', description: 'Read a UTF-8 text file inside the authorized workstation root (maximum 1 MiB).', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'write_file', description: 'Write UTF-8 text to a file inside the authorized workstation root. Creates parent folders. This changes workstation files.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path','content'], additionalProperties: false }, annotations: { destructiveHint: true } },
  { name: 'run_command', description: 'Run PowerShell as the logged-in user only when the local launcher was started with -EnableShell. This is privileged arbitrary command execution.', inputSchema: { type: 'object', properties: { command: { type: 'string' }, cwd: { type: 'string' } }, required: ['command'], additionalProperties: false }, annotations: { destructiveHint: true, openWorldHint: true } },
  { name: 'browser_create_session', description: 'Launch an isolated local HeavenzFire browser session. You must supply exact HTTP(S) origins the agent is allowed to visit.', inputSchema: { type: 'object', properties: { allowedOrigins: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 20 }, startUrl: { type: 'string' } }, required: ['allowedOrigins'], additionalProperties: false }, annotations: { readOnlyHint: false } },
  { name: 'browser_list_sessions', description: 'List active isolated HeavenzFire browser sessions.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'browser_close_session', description: 'Close an isolated browser session and discard its temporary context.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'], additionalProperties: false }, annotations: { destructiveHint: true } },
  { name: 'browser_navigate', description: 'Navigate an existing session to an origin already in its allowlist.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, url: { type: 'string' } }, required: ['sessionId','url'], additionalProperties: false } },
  { name: 'browser_click', description: 'Click the first element matching a CSS selector in an existing browser session.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, selector: { type: 'string' } }, required: ['sessionId','selector'], additionalProperties: false } },
  { name: 'browser_fill', description: 'Fill a form control matching a CSS selector in an existing browser session.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, selector: { type: 'string' }, value: { type: 'string' } }, required: ['sessionId','selector','value'], additionalProperties: false } },
  { name: 'browser_press', description: 'Press a keyboard key on the element matching a CSS selector.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, selector: { type: 'string' }, key: { type: 'string' } }, required: ['sessionId','selector','key'], additionalProperties: false } },
  { name: 'browser_scroll', description: 'Scroll the current browser page by the supplied pixel delta.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, deltaY: { type: 'number' }, deltaX: { type: 'number' } }, required: ['sessionId'], additionalProperties: false } },
  { name: 'browser_back', description: 'Navigate the browser session back one history entry.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'], additionalProperties: false } },
  { name: 'browser_forward', description: 'Navigate the browser session forward one history entry.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'], additionalProperties: false } },
  { name: 'browser_reload', description: 'Reload the current browser page.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'], additionalProperties: false } },
  { name: 'browser_snapshot', description: 'Return the current page URL, title, and bounded visible page text.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'browser_screenshot', description: 'Capture the current browser viewport as JPEG base64.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'browser_work_list_sessions', description: 'List explicitly enabled, short-lived Chrome DevTools Work tab sessions.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'browser_work_request', description: 'Queue one bounded action for an explicitly enabled Chrome DevTools Work tab. Targets must use hf:N indexes from a fresh snapshot. The panel previews the exact target and fill text before per-action approval.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, action: { type: 'string', enum: ['snapshot','inspect','click','fill','press'] }, selector: { type: 'string', description: 'Numbered hf:N target from the latest snapshot; required for inspect, click, fill, and press.' }, value: { type: 'string' }, key: { type: 'string' } }, required: ['sessionId','action'], additionalProperties: false }, annotations: { destructiveHint: true } },
  { name: 'browser_work_get_request', description: 'Read the status and result of a queued Chrome DevTools Work action.', inputSchema: { type: 'object', properties: { requestId: { type: 'string' } }, required: ['requestId'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'browser_work_cancel_request', description: 'Cancel a queued or in-progress Chrome DevTools Work action.', inputSchema: { type: 'object', properties: { requestId: { type: 'string' } }, required: ['requestId'], additionalProperties: false }, annotations: { destructiveHint: true } }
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

function assertSafeContentPath(relative) {
  const normalized = String(relative).replace(/\\/g, '/');
  const segments = normalized.split('/');
  if (segments.some(segment => segment.toLowerCase() === '.git')) throw new Error('git_metadata_access_denied');
  const base = path.posix.basename(normalized).toLowerCase();
  if (base === '.env' || /\.(?:pem|key|pfx|p12|dpapi)$/i.test(base) ||
      /(?:token|secret|credential|private[-_]?key)/i.test(base)) {
    throw new Error('credential_or_secret_file_access_denied');
  }
}
function assertWritableBranch() {
  const rootResult = spawnSync('git', ['-C', ROOT, 'rev-parse', '--show-toplevel'], {
    encoding: 'utf8', windowsHide: true
  });
  if (rootResult.error || rootResult.status !== 0) throw new Error('write_requires_git_repository_root');
  const gitRoot = path.resolve(String(rootResult.stdout || '').trim());
  if (process.platform === 'win32'
      ? gitRoot.toLowerCase() !== ROOT.toLowerCase()
      : gitRoot !== ROOT) {
    throw new Error('write_root_must_be_repository_root');
  }
  const branchResult = spawnSync('git', ['-C', gitRoot, 'branch', '--show-current'], {
    encoding: 'utf8', windowsHide: true
  });
  const branch = String(branchResult.stdout || '').trim();
  if (branchResult.error || branchResult.status !== 0 || !branch) throw new Error('write_requires_attached_branch');
  if (['main', 'master'].includes(branch.toLowerCase())) throw new Error('write_blocked_on_main_branch');
  return branch;
}
async function walkFiles(root, visit) {
  const deadline = Date.now() + WALK_TIMEOUT_MS;
  const queue = [{ directory: root, depth: 0 }];
  let visited = 0;
  while (queue.length) {
    if (Date.now() > deadline) throw new Error('search_stopped_after_15_second_limit');
    if (visited >= MAX_WALK_ENTRIES) throw new Error('search_stopped_after_10000_entry_limit');
    const item = queue.shift();
    let entries;
    try { entries = await fs.readdir(item.directory, { withFileTypes: true }); }
    catch (error) {
      if (['EACCES', 'EPERM', 'ENOENT', 'ENOTDIR'].includes(error.code)) continue;
      throw error;
    }
    for (const entry of entries) {
      if (++visited > MAX_WALK_ENTRIES) throw new Error('search_stopped_after_10000_entry_limit');
      const fullPath = path.join(item.directory, entry.name);
      let stat;
      try { stat = await fs.lstat(fullPath); }
      catch (error) {
        if (['EACCES', 'EPERM', 'ENOENT'].includes(error.code)) continue;
        throw error;
      }
      if (stat.isSymbolicLink()) continue;
      const relative = path.relative(ROOT, fullPath);
      try { assertSafeContentPath(relative); } catch { continue; }
      await visit(fullPath, entry, stat);
      if (stat.isDirectory() && item.depth < MAX_WALK_DEPTH) queue.push({ directory: fullPath, depth: item.depth + 1 });
    }
  }
}
const BROWSER_PORT = Number(process.env.HF_BROWSER_PORT || 18889);
const BROWSER_URL = 'http://127.0.0.1:' + BROWSER_PORT;
const WORK_BRIDGE_PORT = Number(process.env.HF_DEVTOOLS_PORT || 18995);
const WORK_BRIDGE_URL = 'http://127.0.0.1:' + WORK_BRIDGE_PORT;
const BROWSER_ENTRY = path.resolve(__dirname, '..', 'BrowserPlatform', 'server.cjs');
let browserChild;

async function browserHealthReady(timeoutMs) {
  const response = await fetch(BROWSER_URL + '/health', { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) return false;
  let health;
  try { health = await response.json(); }
  catch { throw new Error('browser_port_occupied_by_unexpected_service_or_mode'); }
  if (health.service === 'heavenzfire-browser-platform' && health.mode === 'local') return true;
  throw new Error('browser_port_occupied_by_unexpected_service_or_mode');
}

async function ensureBrowserService() {
  try {
    if (await browserHealthReady(800)) return;
  } catch (error) {
    if (error.message === 'browser_port_occupied_by_unexpected_service_or_mode') throw error;
  }
  try { await fs.access(path.join(__dirname, '..', 'BrowserPlatform', 'node_modules', 'playwright')); }
  catch { throw new Error('browser_runtime_not_installed_run_BrowserPlatform_Install_script'); }
  if (!Number.isInteger(BROWSER_PORT) || BROWSER_PORT < 1 || BROWSER_PORT > 65535) throw new Error('browser_port_invalid');
  if (!browserChild || browserChild.exitCode !== null) {
    browserChild = spawn(process.execPath, [BROWSER_ENTRY], {
      cwd: path.dirname(BROWSER_ENTRY),
      windowsHide: true,
      stdio: 'ignore',
      env: { ...process.env, HF_BROWSER_MODE: 'local', HF_BROWSER_HOST: '127.0.0.1', HF_BROWSER_PORT: String(BROWSER_PORT), HF_BROWSER_TOKEN: '' }
    });
  }
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      if (await browserHealthReady(1000)) return;
    } catch (error) {
      if (error.message === 'browser_port_occupied_by_unexpected_service_or_mode') throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  throw new Error('HeavenzFire Browser Platform did not start. Confirm Node.js 20.18+ and run npm install plus npx playwright install chromium in UnifiedField/BrowserPlatform.');
}

async function browserRequest(method, route, payload) {
  await ensureBrowserService();
  const response = await fetch(BROWSER_URL + route, {
    method,
    headers: payload ? { 'content-type': 'application/json' } : {},
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(25000)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Browser request failed with HTTP ' + response.status);
  return data;
}

async function workBridgeRequest(method, route, payload) {
  const response = await fetch(WORK_BRIDGE_URL + route, {
    method,
    headers: payload ? { 'content-type': 'application/json' } : {},
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(10000),
    cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok !== true) {
    throw new Error(data.error || 'HeavenzFire Work bridge HTTP ' + response.status);
  }
  return data;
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
    if (args.path) assertSafeContentPath(args.path);
    const target = args.path ? safePath(args.path) : ROOT;
    await realSafePath(args.path || '.');
    const entries = await fs.readdir(target, { withFileTypes: true });
    return entries.slice(0, 500).map(e => ({ name: e.name, type: e.isDirectory() ? 'directory' : e.isFile() ? 'file' : 'other' }));
  }
  if (name === 'read_file') {
    assertSafeContentPath(args.path);
    const target = await realSafePath(args.path);
    const stat = await fs.stat(target);
    if (!stat.isFile() || stat.size > MAX_BODY || stat.nlink > 1) throw new Error('file_not_regular_over_1MiB_or_hardlinked');
    return { path: args.path, content: await fs.readFile(target, 'utf8') };
  }

  if (name === 'list_directory') {
    assertSafeContentPath(args.path);
    const target = await realSafePath(args.path);
    const directory = await fs.stat(target);
    if (!directory.isDirectory()) throw new Error('path_not_directory');
    const entries = await fs.readdir(target, { withFileTypes: true });
    const result = [];
    for (const entry of entries) {
      const fullPath = path.join(target, entry.name);
      let stat;
      try { stat = await fs.lstat(fullPath); } catch { continue; }
      if (stat.isSymbolicLink()) continue;
      try { assertSafeContentPath(path.relative(ROOT, fullPath)); } catch { continue; }
      result.push({
        name: entry.name,
        path: path.relative(ROOT, fullPath).split(path.sep).join('/'),
        type: stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : 'other',
        size: stat.size,
        modified: stat.mtime.toISOString()
      });
    }
    return result.slice(0, 500);
  }
  if (name === 'get_file_info') {
    assertSafeContentPath(args.path);
    const target = await realSafePath(args.path);
    const stat = await fs.lstat(target);
    if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile()) || (stat.isFile() && stat.nlink > 1)) {
      throw new Error('path_not_safe_regular_file_or_directory');
    }
    return {
      path: args.path,
      size: stat.size,
      isDirectory: stat.isDirectory(),
      isFile: stat.isFile(),
      modified: stat.mtime.toISOString()
    };
  }
  if (name === 'find_largest_files' || name === 'search_files') {
    assertSafeContentPath(args.path);
    const target = await realSafePath(args.path);
    const stat = await fs.stat(target);
    if (!stat.isDirectory()) throw new Error('search_root_not_directory');
    if (name === 'search_files' &&
        (typeof args.query !== 'string' || !args.query.trim() || args.query.length > 256)) {
      throw new Error('query_must_contain_1_to_256_characters');
    }
    const limit = Number.isInteger(args.limit)
      ? Math.max(1, Math.min(name === 'find_largest_files' ? 50 : MAX_RESULTS, args.limit))
      : (name === 'find_largest_files' ? 20 : 100);
    const results = [];
    const needle = name === 'search_files' ? args.query.toLocaleLowerCase() : '';
    await walkFiles(target, async (fullPath, entry, itemStat) => {
      if (name === 'find_largest_files' && itemStat.isFile()) {
        results.push({ path: path.relative(ROOT, fullPath).split(path.sep).join('/'), size: itemStat.size });
      }
      if (name === 'search_files' && entry.name.toLocaleLowerCase().includes(needle)) {
        results.push({ path: path.relative(ROOT, fullPath).split(path.sep).join('/'), directory: itemStat.isDirectory(), size: itemStat.size });
      }
    });
    if (name === 'find_largest_files') results.sort((a, b) => b.size - a.size);
    return results.slice(0, limit);
  }

  if (name === 'write_file') {
    if (typeof args.content !== 'string' || Buffer.byteLength(args.content) > MAX_BODY) throw new Error('content_over_1MiB');
    assertSafeContentPath(args.path);
    const writeBranch = assertWritableBranch();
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
    if (assertWritableBranch() !== writeBranch) throw new Error('write_branch_changed_during_operation');
    await fs.writeFile(target, args.content, { encoding: 'utf8', flag: 'w' });
    return { written: true, path: args.path, bytes: Buffer.byteLength(args.content), branch: writeBranch };
  }
  if (name === 'create_directory') {
    assertSafeContentPath(args.path);
    const target = safePath(args.path);
    const branch = assertWritableBranch();
    if (await fs.stat(path.dirname(target)).catch(() => null) === null) throw new Error('directory_parent_must_exist');
    await realSafePath(path.relative(ROOT, path.dirname(target)));
    try { await fs.lstat(target); throw new Error('target_already_exists'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (assertWritableBranch() !== branch) throw new Error('write_branch_changed_during_operation');
    await fs.mkdir(target);
    const created = await fs.lstat(target);
    if (!created.isDirectory() || created.isSymbolicLink()) throw new Error('created_path_not_regular_directory');
    return { created: true, path: args.path, branch };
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
  if (name === 'browser_create_session') return (await browserRequest('POST', '/v1/sessions', args)).session;
  if (name === 'browser_list_sessions') return await browserRequest('GET', '/v1/sessions');
  if (name === 'browser_close_session') return await browserRequest('DELETE', '/v1/sessions/' + encodeURIComponent(args.sessionId));
  const browserActions = {
    browser_navigate: { type: 'navigate', url: args.url },
    browser_click: { type: 'click', selector: args.selector },
    browser_fill: { type: 'fill', selector: args.selector, value: args.value },
    browser_press: { type: 'press', selector: args.selector, key: args.key },
    browser_scroll: { type: 'scroll', deltaX: args.deltaX, deltaY: args.deltaY },
    browser_back: { type: 'back' },
    browser_forward: { type: 'forward' },
    browser_reload: { type: 'reload' },
    browser_snapshot: { type: 'snapshot' },
    browser_screenshot: { type: 'screenshot' }
  };
  if (browserActions[name]) return (await browserRequest('POST', '/v1/sessions/' + encodeURIComponent(args.sessionId) + '/actions', browserActions[name])).result;
  if (name === 'browser_work_list_sessions') return (await workBridgeRequest('GET', '/api/work/sessions')).sessions;
  if (name === 'browser_work_request') {
    const payload = { sessionId: args.sessionId, action: args.action };
    for (const key of ['selector','value','key','resourceUrl','content']) {
      if (args[key] !== undefined) payload[key] = args[key];
    }
    return await workBridgeRequest('POST', '/api/work/request', payload);
  }
  if (name === 'browser_work_get_request') {
    if (!/^[a-f0-9]{32}$/.test(String(args.requestId || ''))) throw new Error('invalid_work_request_id');
    return (await workBridgeRequest('GET', '/api/work/requests/' + args.requestId)).request;
  }
  if (name === 'browser_work_cancel_request') {
    if (!/^[a-f0-9]{32}$/.test(String(args.requestId || ''))) throw new Error('invalid_work_request_id');
    return await workBridgeRequest('POST', '/api/work/cancel/' + args.requestId, {});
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
      const toolName = msg.params?.name;
      const result = await callTool(toolName, msg.params?.arguments || {});
      if (toolName === 'browser_screenshot') {
        if (!result || !['image/jpeg', 'image/png'].includes(result.mimeType) ||
            typeof result.base64 !== 'string' || !result.base64) {
          throw new Error('browser_screenshot_payload_invalid');
        }
        const { base64, ...metadata } = result;
        return reply(res, 200, rpcResult(msg.id, {
          content: [{ type: 'image', data: base64, mimeType: metadata.mimeType }],
          structuredContent: metadata,
          isError: false
        }));
      }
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
