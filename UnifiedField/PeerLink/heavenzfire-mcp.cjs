'use strict';

// Stateless MCP Streamable HTTP server for the user's own Windows workstation.
// Node 18+. No third-party runtime dependencies. Protect with a high-entropy bearer token.
const http = require('node:http');
const fs = require('node:fs/promises');
const fssync = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');

const HOST = process.env.HF_MCP_HOST || '127.0.0.1';
const PORT = Number(process.env.HF_MCP_PORT || 18888);
const TOKEN = process.env.HF_MCP_TOKEN || '';
const ROOT = path.resolve(process.env.HF_MCP_ROOT || path.join(__dirname, '..', '..'));
const EXTRA_ROOTS = (() => {
  const parsed = JSON.parse(process.env.HF_MCP_EXTRA_ROOTS || '{}');
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('extra_roots_must_be_object');
  const entries = Object.entries(parsed);
  if (entries.length > 4) throw new Error('too_many_extra_roots');
  return Object.freeze(Object.fromEntries(entries.map(([name, value]) => {
    if (!/^[a-z0-9-]{1,32}$/.test(name) || typeof value !== 'string' || !path.isAbsolute(value)) throw new Error('invalid_extra_root');
    const resolved = path.resolve(value);
    if (!fssync.existsSync(resolved) || !fssync.statSync(resolved).isDirectory()) throw new Error('extra_root_unavailable');
    return [name, fssync.realpathSync(resolved)];
  })));
})();
const MAX_BODY = 1024 * 1024;
const PROTOCOL = '2025-03-26';
const TOOLS = [
  { name: 'heavenzfire_status', description: 'Check the local HeavenzFire bridge and MCP service health.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'list_files', description: 'List files and folders inside the authorized workstation root. Supply a relative path; empty means the root.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'read_file', description: 'Read a UTF-8 text file inside the authorized workstation root (maximum 1 MiB).', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'write_file', description: 'Write UTF-8 text to a file inside the authorized workstation root. Creates parent folders. This changes workstation files.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path','content'], additionalProperties: false }, annotations: { destructiveHint: true } },
  { name: 'run_command', description: 'Run PowerShell as the logged-in user only when the local launcher was started with -EnableShell. This is privileged arbitrary command execution.', inputSchema: { type: 'object', properties: { command: { type: 'string' }, cwd: { type: 'string' } }, required: ['command'], additionalProperties: false }, annotations: { destructiveHint: true, openWorldHint: true } }
];


// Visible terminal log: every GPT request/tool call prints here and appends to a log file.
// Never logs tokens, keys, or file contents.
const LOG_FILE = process.env.HF_MCP_LOG || path.join(os.homedir(), 'AppData', 'Local', 'HeavenzFire', 'logs', 'mcp-visible.log');
function redactCmd(c){return String(c).replace(/(bearer\s+)[A-Za-z0-9._~+\/-]+/gi,'$1[REDACTED]').replace(/((?:password|passwd|pwd|token|secret|api[_-]?key|authorization)\s*[:=]\s*)('[^']*'|"[^"]*"|\S+)/gi,'$1[REDACTED]').replace(/\b[A-Za-z0-9+/_-]{40,}={0,2}\b/g,'[REDACTED-LONG]').slice(0,300);}
function rotateLog(){try{if(fssync.statSync(LOG_FILE).size>5*1024*1024){fssync.renameSync(LOG_FILE,LOG_FILE+'.1');}}catch{}}
function vlog(line) { rotateLog();
  const stamped = `[${new Date().toISOString()}] ${line}`;
  process.stdout.write(stamped + '\n');
  try { fssync.mkdirSync(path.dirname(LOG_FILE), { recursive: true }); fssync.appendFileSync(LOG_FILE, stamped + '\n'); } catch {}
}

function reply(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': 'https://chatgpt.com', 'access-control-allow-headers': 'authorization, content-type, mcp-session-id, mcp-protocol-version', 'access-control-allow-methods': 'POST, GET, DELETE, OPTIONS', ...headers });
  res.end(JSON.stringify(body));
}
function rpcError(id, code, message) { return { jsonrpc: '2.0', id: id ?? null, error: { code, message } }; }
function rpcResult(id, result) { return { jsonrpc: '2.0', id, result }; }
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
const OAUTH_CLIENT_ID = process.env.HF_MCP_OAUTH_CLIENT_ID || 'heavenzfire-gpt';
const oauthCodes = new Map();   // Short-lived authorization codes stay memory-only.
const oauthTokens = new Map();  // sha256(access token) -> expires
const oauthRefresh = new Map(); // sha256(refresh token) -> expires
const sha256 = v => crypto.createHash('sha256').update(String(v)).digest('hex');
const b64url = b => b.toString('base64url');
// Only SHA-256 grant hashes and expiry metadata survive restart; bearer plaintext stays client-side.
const OAUTH_STATE_DIR = path.resolve(process.env.HF_MCP_STATE_DIR || path.join(os.homedir(), 'AppData', 'Local', 'HeavenzFire', 'state'));
const OAUTH_STATE_FILE = path.join(OAUTH_STATE_DIR, 'mcp-oauth-state.json');
let oauthPersistChain = Promise.resolve();

async function loadOAuthState() {
  await fs.mkdir(OAUTH_STATE_DIR, { recursive: true });
  let stat;
  try { stat = await fs.lstat(OAUTH_STATE_FILE); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink > 1 || stat.size > 65536)
    throw new Error('oauth_state_file_unsafe');
  const state = JSON.parse(await fs.readFile(OAUTH_STATE_FILE, 'utf8'));
  if (!state || state.version !== 1 || !Array.isArray(state.access) || !Array.isArray(state.refresh))
    throw new Error('oauth_state_file_invalid');
  const now = Date.now();
  for (const [map, entries] of [[oauthTokens, state.access], [oauthRefresh, state.refresh]]) {
    for (const entry of entries) {
      if (!Array.isArray(entry) || entry.length !== 2 || !/^[a-f0-9]{64}$/.test(entry[0]) ||
          !Number.isFinite(entry[1]) || entry[1] <= now)
        throw new Error('oauth_state_entry_invalid');
      map.set(entry[0], entry[1]);
    }
  }
}

function persistOAuthState() {
  const operation = oauthPersistChain.then(async () => {
    prune(oauthTokens);
    prune(oauthRefresh);
    await fs.mkdir(OAUTH_STATE_DIR, { recursive: true });
    const snapshot = JSON.stringify({
      version: 1,
      access: [...oauthTokens.entries()],
      refresh: [...oauthRefresh.entries()]
    });
    const temporary = OAUTH_STATE_FILE + '.' + process.pid + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
    try {
      await fs.writeFile(temporary, snapshot, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
      await fs.rename(temporary, OAUTH_STATE_FILE);
    } catch (error) {
      try { await fs.unlink(temporary); } catch {}
      throw error;
    }
  });
  oauthPersistChain = operation.catch(() => {});
  return operation;
}
function secretEqual(supplied, expected) {
  const a = Buffer.from(String(supplied || '')), b = Buffer.from(String(expected || ''));
  return b.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}
function issuer(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || `${HOST}:${PORT}`).split(',')[0].trim();
  return `${proto}://${host}`;
}
function prune(map) { const now = Date.now(); for (const [k, v] of map) if ((v.expires ?? v) < now) map.delete(k); }
function auth(req) {
  const supplied = String(req.headers.authorization || '').match(/^Bearer (.+)$/i)?.[1] || '';
  if (!supplied) return false;
  if (secretEqual(supplied, TOKEN)) return true;
  prune(oauthTokens);
  return (oauthTokens.get(sha256(supplied)) || 0) > Date.now();
}
async function formBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) throw new Error('request_too_large'); chunks.push(chunk); }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}
function html(res, status, text) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
}
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function authorizePage(params, error = '') {
  const fields = ['client_id','redirect_uri','response_type','state','code_challenge','code_challenge_method','scope','resource']
    .map(k => `<input type="hidden" name="${k}" value="${esc(params.get(k) || '')}">`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>HeavenzFire MCP</title></head>
<body style="font-family:system-ui;background:#0b0b12;color:#eee;display:grid;place-items:center;min-height:100vh;margin:0">
<form method="POST" action="/oauth/authorize" style="background:#171724;padding:2rem;border-radius:1rem;max-width:26rem;width:90%">
<h1>HeavenzFire MCP</h1><p>Approve GPT access to your workstation MCP. Paste your HeavenzFire MCP bearer key to approve.</p>
${error ? `<p style="color:#ff8a8a">${esc(error)}</p>` : ''}${fields}
<label>Bearer key<br><input type="password" name="key" required autocomplete="off" style="width:100%;padding:.6rem;margin:.4rem 0 1rem"></label>
<button type="submit" style="padding:.7rem 1.4rem;border:0;border-radius:.5rem;background:#7c3aed;color:#fff;font-size:1rem">Approve</button>
</form></body></html>`;
}
function validRedirect(uri) {
  try { const u = new URL(uri); return u.protocol === 'https:' && u.hostname === 'chatgpt.com' && u.pathname.startsWith('/connector/oauth/'); }
  catch { return false; }
}
async function handleOAuth(req, res, url) {
  const iss = issuer(req);
  if (req.method === 'GET' && url.pathname === '/.well-known/oauth-authorization-server') {
    return reply(res, 200, { issuer: iss, authorization_endpoint: `${iss}/oauth/authorize`, token_endpoint: `${iss}/oauth/token`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic', 'none'],
      scopes_supported: ['mcp'] });
  }
  if (req.method === 'GET' && (url.pathname === '/.well-known/oauth-protected-resource' || url.pathname === '/.well-known/oauth-protected-resource/mcp')) {
    return reply(res, 200, { resource: `${iss}/mcp`, authorization_servers: [iss], scopes_supported: ['mcp'], bearer_methods_supported: ['header'] });
  }
  if (url.pathname === '/oauth/authorize' && req.method === 'GET') {
    const q = url.searchParams;
    if (q.get('client_id') !== OAUTH_CLIENT_ID) return html(res, 400, authorizePage(q, 'Unknown client_id. Use: ' + OAUTH_CLIENT_ID));
    if (!validRedirect(q.get('redirect_uri') || '')) return html(res, 400, authorizePage(q, 'Invalid redirect_uri.'));
    if ((q.get('response_type') || 'code') !== 'code') return html(res, 400, authorizePage(q, 'Only response_type=code is supported.'));
    return html(res, 200, authorizePage(q));
  }
  if (url.pathname === '/oauth/authorize' && req.method === 'POST') {
    const f = await formBody(req);
    if (f.get('client_id') !== OAUTH_CLIENT_ID || !validRedirect(f.get('redirect_uri') || '')) return html(res, 400, authorizePage(f, 'Invalid client or redirect.'));
    if (!secretEqual(f.get('key'), TOKEN)) return html(res, 401, authorizePage(f, 'Wrong key. Nothing was approved.'));
    prune(oauthCodes);
    const code = b64url(crypto.randomBytes(32));
    oauthCodes.set(sha256(code), { redirectUri: f.get('redirect_uri'), codeChallenge: f.get('code_challenge') || '', expires: Date.now() + 5 * 60 * 1000 });
    const back = new URL(f.get('redirect_uri'));
    back.searchParams.set('code', code);
    if (f.get('state')) back.searchParams.set('state', f.get('state'));
    res.writeHead(302, { location: back.toString(), 'cache-control': 'no-store' });
    return res.end();
  }
  if (url.pathname === '/oauth/token' && req.method === 'POST') {
    const f = await formBody(req);
    const basic = String(req.headers.authorization || '').match(/^Basic (.+)$/i)?.[1];
    let basicId = '', basicSecret = '';
    if (basic) { const d = Buffer.from(basic, 'base64').toString('utf8'); const i = d.indexOf(':'); basicId = d.slice(0, i); basicSecret = d.slice(i + 1); }
    const clientId = f.get('client_id') || basicId;
    const clientSecret = f.get('client_secret') || basicSecret;
    if (clientId && clientId !== OAUTH_CLIENT_ID) return reply(res, 401, { error: 'invalid_client' });
    if (clientSecret && !secretEqual(clientSecret, TOKEN)) return reply(res, 401, { error: 'invalid_client' });
    const issue = async (replacedRefreshHash = null) => {
      const access = b64url(crypto.randomBytes(32));
      const refresh = b64url(crypto.randomBytes(32));
      const accessHash = sha256(access);
      const refreshHash = sha256(refresh);
      if (replacedRefreshHash) oauthRefresh.delete(replacedRefreshHash);
      oauthTokens.set(accessHash, Date.now() + 60 * 60 * 1000);
      oauthRefresh.set(refreshHash, Date.now() + 30 * 24 * 60 * 60 * 1000);
      try { await persistOAuthState(); }
      catch (error) {
        oauthTokens.delete(accessHash);
        oauthRefresh.delete(refreshHash);
        throw error;
      }
      return reply(res, 200, { access_token: access, token_type: 'Bearer', expires_in: 3600, refresh_token: refresh, scope: 'mcp' });
    };
    if (f.get('grant_type') === 'refresh_token') {
      prune(oauthRefresh);
      const key = sha256(f.get('refresh_token') || '');
      if ((oauthRefresh.get(key) || 0) <= Date.now()) return reply(res, 400, { error: 'invalid_grant' });
      return issue(key);
    }
    if (f.get('grant_type') !== 'authorization_code') return reply(res, 400, { error: 'unsupported_grant_type' });
    prune(oauthCodes);
    const key = sha256(f.get('code') || '');
    const grant = oauthCodes.get(key);
    if (!grant || grant.expires < Date.now()) return reply(res, 400, { error: 'invalid_grant' });
    if (f.get('redirect_uri') && f.get('redirect_uri') !== grant.redirectUri) return reply(res, 400, { error: 'invalid_grant' });
    if (grant.codeChallenge) {
      const verifier = f.get('code_verifier') || '';
      if (!verifier || b64url(crypto.createHash('sha256').update(verifier).digest()) !== grant.codeChallenge)
        return reply(res, 400, { error: 'invalid_grant' });
    }
    oauthCodes.delete(key);
    return issue();
  }
  return reply(res, 404, { error: 'not_found' });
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
function scopedPath(relative) {
  if (typeof relative !== 'string' || !relative.trim()) throw new Error('path_required');
  const match = /^@([a-z0-9-]+)(?:[\\/](.*))?$/i.exec(relative);
  const scope = match ? match[1].toLowerCase() : null;
  if (match && !Object.hasOwn(EXTRA_ROOTS, scope)) throw new Error('path_scope_not_authorized');
  const root = scope ? EXTRA_ROOTS[scope] : ROOT;
  const subpath = match ? (match[2] || '.') : relative;
  const target = path.resolve(root, subpath);
  const rel = path.relative(root, target);
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) throw new Error('path_outside_authorized_root');
  return { root, target, scope, subpath };
}
function safePath(relative) { return scopedPath(relative).target; }
function assertInsideRoot(rootReal, candidateReal) {
  const relative = path.relative(rootReal, candidateReal);
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw new Error('symlink_outside_authorized_root');
}
async function assertSafeExistingParent(target, root) {
  const rootReal = await fs.realpath(root);
  let parent = path.dirname(target);
  while (true) {
    try { assertInsideRoot(rootReal, await fs.realpath(parent)); return; }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const next = path.dirname(parent);
      if (next === parent) throw error;
      parent = next;
    }
  }
}
async function realSafePath(relative, allowMissing = false) {
  const { root, target } = scopedPath(relative);
  const checked = allowMissing ? path.dirname(target) : target;
  const real = await fs.realpath(checked);
  assertInsideRoot(await fs.realpath(root), real);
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
function assertWritableBranch(root = ROOT, extraScope = false) {
  const rootResult = execFileSync('git', ['-C', root, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
  const gitRoot = path.resolve(String(rootResult).trim());
  const relative = path.relative(gitRoot, root);
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw new Error('write_root_outside_repository');
  const branch = execFileSync('git', ['-C', gitRoot, 'branch', '--show-current'], { encoding: 'utf8', windowsHide: true, timeout: 3000 }).trim();
  if (!branch) throw new Error('write_requires_attached_branch');
  if (['main', 'master'].includes(branch.toLowerCase())) throw new Error('write_blocked_on_main_branch');
  if (extraScope && branch !== 'hardbake/local-orchestrator-dots') throw new Error('extra_root_write_requires_hardbake_branch');
  return branch;
}
async function callTool(name, args) {
  if (name === 'heavenzfire_status') {
    const checks = {};
    for (const [key, url] of Object.entries({ peerlink: 'http://127.0.0.1:18990/health', orchestrator: 'http://127.0.0.1:18797/health' })) {
      try { const r = await fetch(url, { signal: AbortSignal.timeout(2000) }); checks[key] = r.ok ? await r.json() : { ok: false, status: r.status }; }
      catch { checks[key] = { ok: false, reachable: false }; }
    }
    return { mcp: 'online', services: checks, authorizedExtraScopes: Object.keys(EXTRA_ROOTS) };
  }
  if (name === 'list_files') {
    if (args.path) assertSafeContentPath(args.path);
    const target = args.path ? safePath(args.path) : ROOT;
    await realSafePath(args.path || '.');
    const entries = await fs.readdir(target, { withFileTypes: true });
    return { path: args.path || '.', entries: entries.slice(0, 500).map(e => ({ name: e.name, type: e.isDirectory() ? 'directory' : e.isFile() ? 'file' : 'other' })) };
  }
  if (name === 'read_file') {
    assertSafeContentPath(args.path);
    const target = await realSafePath(args.path);
    const stat = await fs.stat(target);
    if (!stat.isFile() || stat.size > MAX_BODY || stat.nlink > 1) throw new Error('file_not_regular_over_1MiB_or_hardlinked');
    return { path: args.path, content: await fs.readFile(target, 'utf8') };
  }
  if (name === 'write_file') {
    assertSafeContentPath(args.path);
    const writeScope = scopedPath(args.path);
    const writeBranch = assertWritableBranch(writeScope.root, Boolean(writeScope.scope));
    if (typeof args.content !== 'string' || Buffer.byteLength(args.content) > MAX_BODY) throw new Error('content_over_1MiB');
    const target = writeScope.target;
    // Validate the nearest existing ancestor before mkdir: recursive mkdir follows
    // directory symlinks/junctions and could otherwise create directories outside the scoped root.
    await assertSafeExistingParent(target, writeScope.root);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await realSafePath(args.path, true);
    try {
      const targetReal = await fs.realpath(target);
      const rootReal = await fs.realpath(writeScope.root);
      const targetRel = path.relative(rootReal, targetReal);
      if (targetRel === '..' || targetRel.startsWith('..' + path.sep) || path.isAbsolute(targetRel)) throw new Error('symlink_outside_authorized_root');
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    try {
      const existing = await fs.lstat(target);
      if (existing.isSymbolicLink() || existing.nlink > 1) throw new Error('unsafe_existing_file_link');
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (assertWritableBranch(writeScope.root, Boolean(writeScope.scope)) !== writeBranch) throw new Error('write_branch_changed_during_operation');
    await fs.writeFile(target, args.content, { encoding: 'utf8', flag: 'w' });
    return { written: true, path: args.path, bytes: Buffer.byteLength(args.content), branch: writeBranch };
  }
  if (name === 'run_command') {
    if (process.env.HF_MCP_ALLOW_DESTRUCTIVE !== '1' && /(Remove-Item[^;|]*-Recurse|Format-Volume|Clear-Disk|shutdown\s|Restart-Computer|Stop-Computer|git\s+push[^;|]*\bmain\b|reg\s+delete|bcdedit)/i.test(String(args.command||''))) throw new Error('destructive_command_denied_requires_Zach_approval');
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
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'GET' && url.pathname === '/health') return reply(res, 200, { ok: true, service: 'heavenzfire-mcp', protocol: PROTOCOL, oauth: true, shellEnabled: process.env.HF_MCP_ENABLE_SHELL === '1', pid: process.pid });
  vlog(`${req.method} ${url.pathname}`);
  if (url.pathname.startsWith('/.well-known/oauth') || url.pathname.startsWith('/oauth/')) {
    try { return await handleOAuth(req, res, url); } catch (e) { return reply(res, 400, { error: String(e.message || e) }); }
  }
  if (req.method !== 'POST' || url.pathname !== '/mcp') return reply(res, 404, { error: 'not_found' });
  if (!auth(req)) { vlog('MCP request REJECTED unauthorized'); return reply(res, 401, { error: 'unauthorized' }, { 'www-authenticate': `Bearer resource_metadata="${issuer(req)}/.well-known/oauth-protected-resource"` }); }
  let msg;
  try { msg = await body(req); } catch (e) { return reply(res, 400, { error: e.message }); }
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return reply(res, 400, rpcError(msg?.id, -32600, 'Invalid JSON-RPC request'));
  if (msg.method === 'notifications/initialized' || msg.method === 'notifications/cancelled') return res.writeHead(202).end();
  if (msg.method === 'initialize') return reply(res, 200, rpcResult(msg.id, { protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'heavenzfire-workstation', version: '0.1.0' }, instructions: "Authenticated access to the configured workstation root. File operations stay within that root. PowerShell execution is disabled unless the local launcher is explicitly started with -EnableShell." }));
  if (msg.method === 'ping') return reply(res, 200, rpcResult(msg.id, {}));
  if (msg.method === 'tools/list') return reply(res, 200, rpcResult(msg.id, { tools: TOOLS }));
  if (msg.method === 'tools/call') {
    const a = msg.params?.arguments || {};
    vlog(`GPT TOOL CALL ${msg.params?.name}` + (a.path ? ` path=${a.path}` : '') + (a.command ? ` command=${redactCmd(a.command)}` : '') + (a.content ? ` content_bytes=${Buffer.byteLength(String(a.content))}` : ''));
    try {
      const result = await callTool(msg.params?.name, msg.params?.arguments || {});
      return reply(res, 200, rpcResult(msg.id, normalizeToolResult({ structuredContent: result, isError: false })));
    } catch (e) {
      return reply(res, 200, rpcResult(msg.id, { content: [{ type: 'text', text: String(e.message || e) }], isError: true }));
    }
  }
  return reply(res, 200, rpcError(msg.id, -32601, 'Method not found'));
});
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('HF_MCP_PORT_invalid');
if (!['127.0.0.1','::1','localhost'].includes(HOST)) throw new Error('MCP_server_must_bind_loopback');
if (TOKEN.length < 40) throw new Error('Set HF_MCP_TOKEN to a random secret of at least 40 characters');
loadOAuthState().then(() => {
  server.listen(PORT, HOST, () => vlog(`HeavenzFire MCP VISIBLE TERMINAL ready on ${HOST}:${PORT} root=${ROOT} shell=${process.env.HF_MCP_ENABLE_SHELL === '1' ? 'ENABLED' : 'disabled'} log=${LOG_FILE}`));
}).catch(error => {
  process.stderr.write('HeavenzFire MCP startup blocked: ' + String(error.message || error) + '\n');
  process.exitCode = 1;
});
process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
