'use strict';

// Stateless MCP Streamable HTTP server for the user's own Windows workstation.
// Node 18+. No third-party runtime dependencies. Protect with a high-entropy bearer token.
const http = require('node:http');
const fs = require('node:fs/promises');
const fssync = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const dns = require('node:dns').promises;
const tls = require('node:tls');
const net = require('node:net');
const https = require('node:https');
const { spawn, execFileSync } = require('node:child_process');
const { createIntegrityLedger } = require('./mcp-integrity-ledger.cjs');
const { createCredentialVerifier } = require('./mcp-credential.cjs');
const toolAdapters = require('./tool-adapters.cjs');
const ternaryBridge = require('./ternary-bridge.cjs');
const webBrowseFallback = require('./web-browse-fallback.cjs');
const integrationAdapters = require('./integration-adapters.cjs');
let integrityLedger = null;
let integrityFatal = false;

const HOST = process.env.HF_MCP_HOST || '127.0.0.1';
const PORT = Number(process.env.HF_MCP_PORT || 18888);
const LEGACY_TOKEN = process.env.HF_MCP_TOKEN || '';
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
const VERSION = '0.2.0';
const TOOLS = [
  { name: 'heavenzfire_status', description: 'Check the local HeavenzFire bridge and MCP service health.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'list_files', description: 'List files and folders inside the authorized workstation root. Supply a relative path; empty means the root.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'read_file', description: 'Read a UTF-8 text file inside the authorized workstation root (maximum 1 MiB).', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'write_file', description: 'Write UTF-8 text to a file inside the authorized workstation root. Creates parent folders. This changes workstation files.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path','content'], additionalProperties: false }, annotations: { destructiveHint: true } },
  { name: 'run_command', description: 'Run PowerShell as the logged-in user only when the local launcher was started with -EnableShell. This is privileged arbitrary command execution.', inputSchema: { type: 'object', properties: { command: { type: 'string' }, cwd: { type: 'string' } }, required: ['command'], additionalProperties: false }, annotations: { destructiveHint: true, openWorldHint: true } },
  { name: 'web_search', description: 'Search the public web (free, no API key). Returns titles, URLs, snippets. Use to freely explore/research across domains.', inputSchema: { type: 'object', properties: { query: { type: 'string' }, max_results: { type: 'number' } }, required: ['query'], additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: 'web_fetch', description: 'Fetch a public web page URL and return readable text plus links. Follow links to traverse/research. No paywall bypass.', inputSchema: { type: 'object', properties: { url: { type: 'string' }, max_chars: { type: 'number' } }, required: ['url'], additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: 'web_browse', description: 'Fetch and render page title, readable text and resolved links server-side. Explicit page URLs never become search queries on failure. Internal web_fetch/web_search fallbacks are separately integrity-ledgered; iframe-only fallback is an explicit text-fetch failure.', inputSchema: { type: 'object', properties: { url: { type: 'string' }, query: { type: 'string' } }, additionalProperties: false }, annotations: { openWorldHint: true }, _meta: { ui: { resourceUri: 'ui://heavenzfire/browser' }, 'openai/outputTemplate': 'ui://heavenzfire/browser' } },
  { name: 'system_info', description: 'Read-only local runtime, OS, CPU and memory summary. Does not expose usernames or filesystem paths.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'file_metadata', description: 'Read bounded metadata for a regular file inside the authorized root; never returns file contents.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'file_hash', description: 'Calculate SHA-256 for a regular file inside the authorized root, up to 50 MiB. Secret/key paths remain blocked.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'secret_scan', description: 'Read-only, bounded scan of text files for likely exposed credentials. Returns file/line/pattern only; never returns matched secret values.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, max_files: { type: 'number' } }, required: ['path'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'git_workspace_status', description: 'Read-only Git branch, HEAD and dirty-file summary for a repository inside the authorized root.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'toolchain_inventory', description: 'Discover already-installed local audit, browser, document and developer tools without installing or launching them.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'lighthouse_status', description: 'Detect local Lighthouse, axe-core, Pa11y and Chrome availability. Discovery only; never downloads or installs packages.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'dns_lookup', description: 'Resolve a hostname for diagnostics. Does not scan ports or exploit services.', inputSchema: { type: 'object', properties: { host: { type: 'string' } }, required: ['host'], additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: 'tls_inspect', description: 'Inspect a TLS certificate on port 443 or a localhost test port. No authentication or exploitation.', inputSchema: { type: 'object', properties: { host: { type: 'string' }, port: { type: 'number' } }, required: ['host'], additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: 'http_inspect', description: 'Read HTTP response headers using HEAD on a public host or localhost. Redirects are bounded and private-network targets are blocked.', inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'], additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: 'robots_check', description: 'Fetch a site robots.txt and report whether a supplied path is disallowed. One bounded request; no crawling.', inputSchema: { type: 'object', properties: { url: { type: 'string' }, path: { type: 'string' } }, required: ['url'], additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: 'localhost_port_check', description: 'Check one TCP port on localhost or loopback only. No remote port scanning.', inputSchema: { type: 'object', properties: { port: { type: 'number' }, host: { type: 'string' } }, required: ['port'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'integrity_status', description: 'Read the verified tamper-evident runtime event-chain head and sequence.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'adapter_inventory', description: 'List 49 registered adapters: 39 command adapters and 10 non-command service/library adapters; all 49 have native work. The legacy stubbed count is an alias for non-command, not a claim that those adapters lack native work. Discovery only.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'integration_inventory', description: 'List owner-repository integration surfaces mapped to typed adapters, including live, branch-tested, pending-provisioning, excluded-pending-authorization, and policy-only states. Registry discovery only; no enrollment or network access.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'local_inference_status', description: 'Read-only owner-loopback InferenceFabric model inventory. Cross-checks /v1/models against ollama list on the verified IPv6-loopback provider; never generates inference, downloads models, uses external network, or incurs provider spend. Results are phase-locked and integrity-ledgered.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'adapter_run', description: 'Run one of the 49 adapters through the typed phaselock sequence: validate_input -> authorize -> execute -> verify -> ledger -> return. Dry-run by default; scope denial cannot be overridden. A +1 requires an independent verifier; otherwise successful execution remains ternary 0. Per-phase hashes, timestamps, seed, error taxonomy, gate action, and owner override are persistently recorded.', inputSchema: { type: 'object', properties: { adapter: { type: 'string' }, target: { type: 'string' }, scope: { type: 'object' }, dry_run: { type: 'boolean' }, vars: { type: 'object' }, seed: { type: 'string', minLength: 1, maxLength: 128 }, timeout_ms: { type: 'integer', minimum: 1000, maximum: 300000 }, owner_override: { type: 'object', properties: { ternary: { type: 'integer', enum: [-1, 0, 1] }, reason: { type: 'string', minLength: 1, maxLength: 300 } }, required: ['ternary', 'reason'], additionalProperties: false } }, required: ['adapter','target','scope'], additionalProperties: false }, annotations: { openWorldHint: true } },
  { name: 'ternary_consensus', description: 'Nine isolated seats (3 GPT, 3 Gemini, 3 Muse) with blind first-pass votes, cross-engine verification, deterministic nonlinear ternary aggregation, and per-seat persistent integrity records. Live provider calls are disabled by default to prevent spend; unprovisioned seats return 0. Muse is not Claude. Owner override is explicit and logged. Named targets must be in owner-approved scope.', inputSchema: { type: 'object', properties: { task: { type: 'string', minLength: 1, maxLength: 4000 }, target: { type: 'string' }, scope: { type: 'object' }, seed: { type: 'string', minLength: 1, maxLength: 128 }, timeout_ms: { type: 'integer', minimum: 1000, maximum: 120000 }, owner_override: { type: 'object', properties: { ternary: { type: 'integer', enum: [-1, 0, 1] }, reason: { type: 'string', minLength: 1, maxLength: 300 } }, required: ['ternary', 'reason'], additionalProperties: false } }, required: ['task'], additionalProperties: false }, annotations: { openWorldHint: true } },
  { name: 'integrity_verify', description: 'Re-verify the authenticated runtime event chain and rollback anchor; service fails closed on tampering.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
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
const OAUTH_CLIENT_ID = process.env.HF_MCP_OAUTH_CLIENT_ID || 'heavenzfire-gpt';
const oauthCodes = new Map();   // Short-lived authorization codes stay memory-only.
const oauthTokens = new Map();  // sha256(access token) -> expires
const oauthRefresh = new Map(); // sha256(refresh token) -> expires
const sha256 = v => crypto.createHash('sha256').update(String(v)).digest('hex');
const OWNER_TOKEN_HASH = process.env.HF_MCP_OWNER_TOKEN_HASH || process.env.HF_MCP_TOKEN_HASH || (LEGACY_TOKEN ? sha256(LEGACY_TOKEN) : '');
const CREDENTIAL = createCredentialVerifier(OWNER_TOKEN_HASH, { isHash: true });
const WATCHDOG_STATUS = process.env.HF_MCP_WATCHDOG_STATUS === 'supervised' ? 'supervised' : 'unavailable';
const STARTED_AT = Date.now();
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
  let expiredEntriesPruned = false;
  for (const [map, entries] of [[oauthTokens, state.access], [oauthRefresh, state.refresh]]) {
    for (const entry of entries) {
      if (!Array.isArray(entry) || entry.length !== 2 ||
          !/^[a-f0-9]{64}$/.test(entry[0]) || !Number.isFinite(entry[1]))
        throw new Error('oauth_state_entry_invalid');

      if (entry[1] <= now) {
        expiredEntriesPruned = true;
        continue;
      }
      map.set(entry[0], entry[1]);
    }
  }
  if (expiredEntriesPruned) await persistOAuthState();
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
  if (CREDENTIAL.verify(supplied)) return true;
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
    if (!CREDENTIAL.verify(f.get('key') || '')) return html(res, 401, authorizePage(f, 'Wrong key. Nothing was approved.'));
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
    if (clientSecret && !secretEqual(sha256(clientSecret), OWNER_TOKEN_HASH)) return reply(res, 401, { error: 'invalid_client' });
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

const remoteRequestTimes = new Map();
function isLoopbackHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '::1' || h === '127.0.0.1';
}
function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const p = address.split('.').map(Number);
    return !(p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224 ||
      (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127));
  }
  if (family === 6) {
    const a = address.toLowerCase();
    return a !== '::' && a !== '::1' && !a.startsWith('fc') && !a.startsWith('fd') &&
      !a.startsWith('fe8') && !a.startsWith('fe9') && !a.startsWith('fea') &&
      !a.startsWith('feb') && !a.startsWith('ff');
  }
  return false;
}
async function assertSafeNetworkHost(host) {
  if (typeof host !== 'string' || !host.trim() || host.length > 253 || /[\s/@]/.test(host))
    throw new Error('invalid_host');
  const normalized = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (isLoopbackHost(normalized)) return [{ address: normalized === '::1' ? '::1' : '127.0.0.1', family: normalized === '::1' ? 6 : 4 }];
  const records = await dns.lookup(normalized, { all: true, verbatim: true });
  if (!records.length || records.some(record => !isPublicAddress(record.address)))
    throw new Error('private_or_nonpublic_target_blocked');
  return records;
}
async function requestSafeHttp(url, method, maxBytes) {
  const records = await assertSafeNetworkHost(url.hostname);
  const local = isLoopbackHost(url.hostname);
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  if (!local && !((url.protocol === 'http:' && port === 80) || (url.protocol === 'https:' && port === 443)))
    throw new Error('public_http_target_port_must_be_80_or_443');
  await enforceRemoteRate(url.hostname);
  const transport = url.protocol === 'https:' ? https : http;
  const first = records[0];
  return await new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    const request = transport.request({
      protocol: url.protocol, hostname: url.hostname, port, method,
      path: url.pathname + url.search,
      headers: { 'user-agent': 'HeavenzFireLocal/1.0 (+robots-respecting; contact-not-configured)' },
      servername: net.isIP(url.hostname) ? undefined : url.hostname,
      lookup: (hostname, options, callback) => {
        if (options && options.all) return callback(null, records.map(record => ({ address: record.address, family: record.family })));
        callback(null, first.address, first.family);
      },
      timeout: 8000
    }, response => {
      response.on('data', chunk => {
        size += chunk.length;
        if (size > maxBytes) { request.destroy(new Error('response_body_limit_exceeded')); return; }
        chunks.push(chunk);
      });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers,
        body: Buffer.concat(chunks).toString('utf8'), url: url.toString() }));
    });
    request.on('timeout', () => request.destroy(new Error('http_timeout')));
    request.on('error', error => reject(new Error('http_request_failed:' + (error.code || error.message))));
    request.end();
  });
}
function responseHeader(response, name) {
  const value = response.headers[String(name).toLowerCase()];
  return Array.isArray(value) ? value.join(', ') : (value ?? null);
}

async function enforceRemoteRate(host) {
  if (isLoopbackHost(host)) return;
  const now = Date.now();
  const previous = remoteRequestTimes.get(host) || 0;
  const wait = Math.max(0, 200 - (now - previous)); // own throttle only; provider limits/robots still honored
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  remoteRequestTimes.set(host, Date.now());
}
function toolExists(command) {
  try { return execFileSync('where.exe', [command], { encoding: 'utf8', windowsHide: true, timeout: 1500 }).trim().split(/\r?\n/)[0] || null; }
  catch { return null; }
}
function packageExists(name) {
  try { return require.resolve(name, { paths: [__dirname, ROOT] }); }
  catch { return null; }
}

async function callTool(name, args) {
  if (name === 'integrity_status' || name === 'integrity_verify') return integrityLedger.verify();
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

  if (name === 'web_search' || name === 'web_fetch') {
    const strip = h => String(h).replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi,' ').replace(/<[^>]+>/g,' ')
      .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&nbsp;/g,' ').replace(/&amp;/g,'&')
      .replace(/\s+/g,' ').trim();
    const guard = u => { const x=new URL(u); if(!['http:','https:'].includes(x.protocol)) throw new Error('only_http_https');
      if(/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1|0\.)/i.test(x.hostname)) throw new Error('private_host_blocked'); return x; };
    const get = async u => { const r=await fetch(u,{redirect:'follow',headers:{'user-agent':'Mozilla/5.0 HeavenzFireBrowser/1.0'},signal:AbortSignal.timeout(30000)});
      return {status:r.status,url:r.url,text:(await r.text()).slice(0,2000000)}; };
    if (name === 'web_fetch') {
      let u = new URL(args.url);
      if (!['http:','https:'].includes(u.protocol) || u.username || u.password) throw new Error('http_https_url_without_credentials_required');
      await assertSafeNetworkHost(u.hostname);
      const robotsUrl = new URL('/robots.txt', u);
      const robots = await requestSafeHttp(robotsUrl, 'GET', 100000);
      if (robots.status >= 500) throw new Error('robots_unavailable_scrape_abstained');
      if (robots.status === 200) {
        const rules = [];
        let active = false;
        for (const line of robots.body.split(/\r?\n/)) {
          const clean = line.split('#')[0].trim();
          const colon = clean.indexOf(':');
          if (colon < 0) continue;
          const key = clean.slice(0, colon).trim().toLowerCase();
          const value = clean.slice(colon + 1).trim();
          if (key === 'user-agent') active = value === '*' || value.toLowerCase() === 'heavenzfirelocal';
          else if (active && key === 'disallow' && value) rules.push(value);
        }
        if (rules.some(rule => u.pathname.startsWith(rule))) throw new Error('robots_disallow_scrape_abstained');
      }
      let r;
      for (let hop = 0; hop <= 3; hop++) {
        r = await requestSafeHttp(u, 'GET', 2000000);
        if (![301,302,303,307,308].includes(r.status)) break;
        const location = responseHeader(r, 'location');
        if (!location || hop === 3) throw new Error('redirect_limit_or_missing_location');
        const next = new URL(location, u);
        if (!['http:', 'https:'].includes(next.protocol) || next.username || next.password) throw new Error('redirect_to_invalid_url');
        if (next.hostname.toLowerCase() !== u.hostname.toLowerCase()) await assertSafeNetworkHost(next.hostname);
        u = next;
      }
      const links=[...r.body.matchAll(/href=["']([^"'#]+)["']/gi)].map(m=>{try{return new URL(m[1],u).toString()}catch{return null}}).filter(Boolean);
      const titleMatch = r.body.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
      return {url:u.toString(),title:titleMatch ? strip(titleMatch[1]).slice(0,300) : u.hostname,status:r.status,text:strip(r.body).slice(0,Math.min(args.max_chars||20000,100000)),links:[...new Set(links)].slice(0,100),
        robots_checked:true,body_limit_bytes:2000000,redirects_bounded:true};
    }
    const q=String(args.query||'').trim(); if(!q) throw new Error('query_required');
    const r=await get('https://www.bing.com/search?q='+encodeURIComponent(q));
    const out=[]; const re=/<h2[^>]*><a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a><\/h2>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/gi;
    let m; while((m=re.exec(r.text)) && out.length<Math.min(args.max_results||10,25)){
      let href=m[1].replace(/&amp;/g,'&'); try{const u=new URL(href); const enc=u.searchParams.get('u'); if(enc&&enc.startsWith('a1')) href=Buffer.from(enc.slice(2),'base64url').toString('utf8');}catch{}
      out.push({title:strip(m[2]),url:href,snippet:strip(m[3])}); }
    return {query:q,results:out,count:out.length};
  }

  if (name === 'web_browse') {
    const query = String(args.query || '').trim();
    // Bare domains (en.wikipedia.org/wiki/HTTPS) are URLs, not searches/invalid.
    const bareDomain = v => /^([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(v);
    const normalize = v => { const t = String(v).trim();
      if (t.startsWith('//')) return 'https:' + t;
      if (!/^[a-z][a-z0-9+.-]*:/i.test(t) && bareDomain(t)) return 'https://' + t;
      return t; };
    let target;
    try {
      const rawUrl = args.url ? normalize(args.url) : (bareDomain(query) ? normalize(query) : null);
      target = rawUrl ? new URL(rawUrl) : new URL('https://www.bing.com/search?q=' + encodeURIComponent(query));
      if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) throw new Error('http_https_url_without_credentials_required');
      if (!args.url && !query) throw new Error('url_or_query_required');
      if (!target.hostname || !target.hostname.includes('.') && target.hostname !== 'localhost' && !/^\d+\.\d+\.\d+\.\d+$/.test(target.hostname)) throw new Error('invalid_domain_name');
    } catch (error) {
      return { ok: false, title: 'Unable to browse', text: String(error.message || 'invalid_url'), links: [], source: 'validation', error_code: 'INVALID_URL', error: String(error.message || 'invalid_url'), iframe_url: null };
    }
    const originalUrl = target.toString();
    const maxChars = 30000;
    const allowedFrameHost = host => /(^|\.)(bing\.com|google\.com|github\.com|wikipedia\.org|instagram\.com|meta\.ai)$/i.test(host);
    const htmlText = html => String(html)
      .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript\s*>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/(?:p|div|section|article|h[1-6]|li|br|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, Number(n))))
      .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const extractTitle = html => {
      const match = String(html).match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
      return match ? htmlText(match[1]).slice(0, 300) : '';
    };
    const extractLinks = (html, base) => {
      const found = [];
      for (const match of String(html).matchAll(/<a\b[^>]*href\s*=\s*["']([^"'<>]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        try {
          const link = new URL(match[1], base);
          if (['http:', 'https:'].includes(link.protocol)) found.push({ title: htmlText(match[2]).slice(0, 180) || link.hostname, url: link.toString() });
        } catch {}
        if (found.length >= 100) break;
      }
      return found;
    };
    const robotsAllows = async url => {
      const robots = await requestSafeHttp(new URL('/robots.txt', url), 'GET', 100000);
      if (robots.status >= 500) throw new Error('robots_unavailable_scrape_abstained');
      if (robots.status !== 200) return true;
      let active = false;
      const disallow = [];
      for (const line of robots.body.split(/\r?\n/)) {
        const clean = line.split('#')[0].trim();
        const colon = clean.indexOf(':');
        if (colon < 0) continue;
        const key = clean.slice(0, colon).trim().toLowerCase();
        const value = clean.slice(colon + 1).trim();
        if (key === 'user-agent') active = value === '*' || value.toLowerCase() === 'heavenzfirelocal';
        else if (active && key === 'disallow' && value) disallow.push(value);
      }
      if (disallow.some(rule => url.pathname.startsWith(rule))) throw new Error('robots_disallow_scrape_abstained');
    };
    let primaryError = null;
    const browseInputHash = sha256(JSON.stringify({ url: args.url || null, query: args.query || null }));
    const traceId = sha256('web_browse|' + Date.now() + '|' + browseInputHash).slice(0, 24);
    let browseSequence = 0;
    const nextBrowseSequence = () => ++browseSequence;
    const appendBrowseEvent = async (type, data = {}) => {
      if (!integrityLedger || typeof integrityLedger.append !== 'function') throw Object.assign(new Error('persistent_integrity_ledger_unavailable'), { code: 'LEDGER_UNAVAILABLE' });
      return integrityLedger.append(type, { schema: 'heavenzfire.web-browse-event.v1', trace_id: traceId,
        parent_tool: 'web_browse', sequence: nextBrowseSequence(), input_hash: browseInputHash,
        timestamp: new Date().toISOString(), ...data });
    };
    await appendBrowseEvent('mcp.web_browse.primary.started', { target_hash: sha256(originalUrl) });
    try {
      await assertSafeNetworkHost(target.hostname);
      await robotsAllows(target);
      let response = null, current = target;
      for (let hop = 0; hop <= 3; hop++) {
        response = await requestSafeHttp(current, 'GET', 2000000);
        if (![301, 302, 303, 307, 308].includes(response.status)) break;
        const location = responseHeader(response, 'location');
        if (!location || hop === 3) throw new Error('redirect_limit_or_missing_location');
        const next = new URL(location, current);
        if (!['http:', 'https:'].includes(next.protocol) || next.username || next.password) throw new Error('redirect_to_invalid_url');
        if (next.hostname.toLowerCase() !== current.hostname.toLowerCase()) {
          await assertSafeNetworkHost(next.hostname);
          await robotsAllows(next);
        }
        current = next;
      }
      if (!response || response.status < 200 || response.status >= 400) throw new Error('page_fetch_http_' + (response?.status || 'failed'));
      const text = htmlText(response.body).slice(0, maxChars);
      if (!text) throw new Error('page_returned_no_readable_text');
      const title = extractTitle(response.body) || current.hostname;
      const links = extractLinks(response.body, current);
      await appendBrowseEvent('mcp.web_browse.primary.completed', { status: response.status,
        output_hash: sha256(text), title_hash: sha256(title), links_count: links.length });
      return { ok: true, title, url: current.toString(), status: response.status, text, links,
        source: 'server_fetch', fallback_used: false, robots_checked: true, trace_id: traceId,
        iframe_url: current.protocol === 'https:' && allowedFrameHost(current.hostname) ? current.toString() : null };
    } catch (error) {
      if (error && error.code === 'LEDGER_APPEND_FAILED') throw error;
      if (error && error.code === 'LEDGER_UNAVAILABLE') throw error;
      primaryError = String(error.message || error);
      await appendBrowseEvent('mcp.web_browse.primary.failed', { error_code: error.code || 'PRIMARY_FETCH_FAILED',
        error_hash: sha256(primaryError) });
    }

    return webBrowseFallback.runFallbacks({ args, query, originalUrl, target, maxChars, primaryError,
      allowedFrameHost, callTool,
      traceId, inputHash: browseInputHash, nextSequence: nextBrowseSequence,
      appendLedger: (eventType, entry) => {
        if (!integrityLedger || typeof integrityLedger.append !== 'function') throw Object.assign(new Error('persistent_integrity_ledger_unavailable'), { code: 'LEDGER_UNAVAILABLE' });
        return integrityLedger.append(eventType, entry);
      }
    });
  }
  if (name === 'adapter_inventory') return toolAdapters.inventory();
  if (name === 'integration_inventory') return integrationAdapters.inventory();
  if (name === 'local_inference_status') return integrationAdapters.runLocalInferenceInventory({
    appendLedger: (eventType, entry) => {
      if (!integrityLedger || typeof integrityLedger.append !== 'function') throw Object.assign(new Error('persistent_integrity_ledger_unavailable'), { code: 'LEDGER_UNAVAILABLE' });
      return integrityLedger.append(eventType, entry);
    }
  });
  if (name === 'adapter_run') return toolAdapters.runAdapter(String(args.adapter || ''), { target: args.target, scope: args.scope,
    dryRun: args.dry_run !== false, vars: args.vars || {}, seed: args.seed, timeoutMs: args.timeout_ms, ownerOverride: args.owner_override, allowProviderCalls: false,
    appendLedger: (eventType, entry) => {
      if (!integrityLedger || typeof integrityLedger.append !== 'function') throw Object.assign(new Error('persistent_integrity_ledger_unavailable'), { code: 'LEDGER_UNAVAILABLE' });
      return integrityLedger.append(eventType, entry);
    }
  });
  if (name === 'ternary_consensus') return ternaryBridge.runTernary({ task: args.task, target: args.target, scope: args.scope,
    seed: args.seed, timeoutMs: args.timeout_ms, ownerOverride: args.owner_override,
    appendLedger: (eventType, entry) => {
      if (!integrityLedger || typeof integrityLedger.append !== 'function') throw Object.assign(new Error('persistent_integrity_ledger_unavailable'), { code: 'LEDGER_UNAVAILABLE' });
      return integrityLedger.append(eventType, entry);
    }
  });
  if (name === 'system_info') {
    return { platform: process.platform, arch: process.arch, node: process.version,
      cpu_count: os.cpus().length, total_memory_bytes: os.totalmem(), free_memory_bytes: os.freemem(),
      uptime_seconds: Math.floor(os.uptime()), process_uptime_seconds: Math.floor(process.uptime()) };
  }
  if (name === 'file_metadata' || name === 'file_hash') {
    assertSafeContentPath(args.path);
    const target = await realSafePath(args.path);
    const stat = await fs.lstat(target);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink > 1) throw new Error('regular_unlinked_file_required');
    if (name === 'file_metadata') return { path: args.path, bytes: stat.size, extension: path.extname(target).toLowerCase(),
      modified_at: stat.mtime.toISOString(), created_at: stat.birthtime.toISOString(), is_read_only: !(stat.mode & 0o200) };
    if (stat.size > 50 * 1024 * 1024) throw new Error('file_over_50MiB');
    const hash = crypto.createHash('sha256');
    for await (const chunk of fssync.createReadStream(target)) hash.update(chunk);
    return { path: args.path, algorithm: 'SHA-256', bytes: stat.size, digest: hash.digest('hex') };
  }
  if (name === 'secret_scan') {
    assertSafeContentPath(args.path);
    const start = await realSafePath(args.path);
    const rootStat = await fs.lstat(start);
    const maxFiles = Math.max(1, Math.min(Number(args.max_files) || 250, 500));
    const findings = [];
    const skipped = { binary: 0, oversized: 0, protected: 0 };
    let scanned = 0, totalBytes = 0;
    const secretRules = [
      { name: 'private_key_pem', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i },
      { name: 'aws_access_key_id', re: /\bAKIA[0-9A-Z]{16}\b/ },
      { name: 'credential_assignment', re: /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|passwd)\s*[:=]\s*["']?[A-Za-z0-9_./+=-]{16,}/i }
    ];
    async function walk(dir) {
      if (scanned >= maxFiles || totalBytes >= 10 * 1024 * 1024) return;
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (scanned >= maxFiles || totalBytes >= 10 * 1024 * 1024) break;
        if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.venv' || entry.name === 'venv' || entry.name === '__pycache__') continue;
        const full = path.join(dir, entry.name);
        if (entry.isSymbolicLink()) { skipped.protected++; continue; }
        if (entry.isDirectory()) { await walk(full); continue; }
        if (!entry.isFile()) continue;
        const relative = path.relative(ROOT, full).split(path.sep).join('/');
        try { assertSafeContentPath(relative); } catch { skipped.protected++; continue; }
        const st = await fs.lstat(full);
        if (st.size > 1024 * 1024) { skipped.oversized++; continue; }
        totalBytes += st.size;
        if (totalBytes > 10 * 1024 * 1024) break;
        const buffer = await fs.readFile(full);
        if (buffer.includes(0)) { skipped.binary++; continue; }
        scanned++;
        const lines = buffer.toString('utf8').split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          for (const rule of secretRules) {
            if (rule.re.test(lines[i]) && !/(example|placeholder|changeme|your[_ -]|dummy|sample)/i.test(lines[i])) {
              findings.push({ path: relative, line: i + 1, pattern: rule.name });
              break;
            }
          }
        }
      }
    }
    if (rootStat.isDirectory()) await walk(start);
    else if (rootStat.isFile()) {
      if (rootStat.size > 1024 * 1024) skipped.oversized++;
      else {
        const buffer = await fs.readFile(start);
        if (buffer.includes(0)) skipped.binary++;
        else {
          scanned++;
          totalBytes = buffer.length;
          const relative = path.relative(ROOT, start).split(path.sep).join('/');
          const lines = buffer.toString('utf8').split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) for (const rule of secretRules) {
            if (rule.re.test(lines[i]) && !/(example|placeholder|changeme|your[_ -]|dummy|sample)/i.test(lines[i])) {
              findings.push({ path: relative, line: i + 1, pattern: rule.name });
              break;
            }
          }
        }
      }
    } else throw new Error('regular_file_or_directory_required');
    return { scanned_files: scanned, scanned_bytes: totalBytes, findings: findings.slice(0, 200), finding_count: findings.length,
      skipped, bounded: true, secret_values_returned: false };
  }
  if (name === 'git_workspace_status') {
    const target = args.path ? await realSafePath(args.path) : ROOT;
    const top = execFileSync('git', ['-C', target, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', windowsHide: true, timeout: 3000 }).trim();
    const branch = execFileSync('git', ['-C', top, 'branch', '--show-current'], { encoding: 'utf8', windowsHide: true, timeout: 3000 }).trim();
    let head = null;
    try { head = execFileSync('git', ['-C', top, 'rev-parse', '--verify', 'HEAD'], { encoding: 'utf8', windowsHide: true, timeout: 3000 }).trim(); }
    catch { /* An initialized but unborn branch has no HEAD yet. */ }
    const status = execFileSync('git', ['-C', top, 'status', '--porcelain=v1', '-uno'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    const lines = status.split(/\r?\n/).filter(Boolean);
    return { branch, head, unborn: !head, tracked_dirty_count: lines.length, tracked_dirty_preview: lines.slice(0, 50).map(line => line.slice(0, 3) + line.slice(3)),
      status_truncated: lines.length > 50, read_only: true };
  }
  if (name === 'toolchain_inventory' || name === 'lighthouse_status') {
    const binaries = ['lighthouse','gitleaks','trivy','semgrep','zap','nuclei','tesseract','pdftotext','docker','code','playwright','ffmpeg','ffprobe','ollama'];
    const found = Object.fromEntries(binaries.map(command => [command, toolExists(command)]));
    const packages = ['lighthouse','axe-core','pa11y','playwright','puppeteer','pdf-parse','sharp','better-sqlite3'];
    const installedPackages = Object.fromEntries(packages.map(name => [name, packageExists(name)]));
    const browserPaths = [
      process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
    ].filter(Boolean);
    const browsers = browserPaths.filter(candidate => fssync.existsSync(candidate));
    if (name === 'lighthouse_status') return { lighthouse_cli: found.lighthouse, lighthouse_package: installedPackages.lighthouse,
      axe_core: installedPackages['axe-core'], pa11y_package: installedPackages.pa11y, browsers, install_performed: false };
    return { binaries: found, node_packages: installedPackages, browsers, runtime: { node: process.version, platform: process.platform },
      install_performed: false, telemetry_added: false };
  }
  if (name === 'dns_lookup') {
    const host = String(args.host || '').trim().replace(/^\[|\]$/g, '');
    if (!host || host.length > 253 || /[\s/@]/.test(host)) throw new Error('invalid_host');
    const records = await dns.lookup(host, { all: true, verbatim: true });
    return { host, records: records.map(record => ({ address: record.address, family: record.family, public: isPublicAddress(record.address) })),
      count: records.length, lookup_only: true };
  }
  if (name === 'tls_inspect') {
    const host = String(args.host || '').trim().replace(/^\[|\]$/g, '');
    const port = args.port === undefined ? 443 : Number(args.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535 || (port !== 443 && !isLoopbackHost(host)))
      throw new Error('tls_port_must_be_443_or_localhost_test_port');
    await assertSafeNetworkHost(host);
    await enforceRemoteRate(host);
    return await new Promise((resolve, reject) => {
      const options = { host, port, rejectUnauthorized: true, servername: net.isIP(host) ? undefined : host };
      const socket = tls.connect(options, () => {
        const cert = socket.getPeerCertificate();
        const result = { host, port, authorized: socket.authorized, authorization_error: socket.authorizationError || null,
          protocol: socket.getProtocol(), cipher: socket.getCipher()?.name || null,
          certificate: cert && cert.subject ? { subject: cert.subject, issuer: cert.issuer, valid_from: cert.valid_from, valid_to: cert.valid_to,
            fingerprint256: cert.fingerprint256, subject_alt_name: cert.subjectaltname || null } : null };
        socket.end(); resolve(result);
      });
      socket.setTimeout(5000, () => { socket.destroy(); reject(new Error('tls_timeout')); });
      socket.on('error', error => reject(new Error('tls_connection_failed:' + error.code)));
    });
  }
  if (name === 'http_inspect' || name === 'robots_check') {
    const raw = String(args.url || '');
    const initial = new URL(raw);
    if (!['http:','https:'].includes(initial.protocol) || initial.username || initial.password) throw new Error('http_https_url_without_credentials_required');
    let current = new URL(initial.toString());
    if (name === 'robots_check') current.pathname = '/robots.txt';
    let response;
    for (let hop = 0; hop <= 3; hop++) {
      response = await requestSafeHttp(current, name === 'http_inspect' ? 'HEAD' : 'GET', name === 'http_inspect' ? 0 : 100000);
      if (![301,302,303,307,308].includes(response.status)) break;
      const location = responseHeader(response, 'location');
      if (!location || hop === 3) throw new Error('redirect_limit_or_missing_location');
      current = new URL(location, current);
    }
    if (name === 'http_inspect') return { url: raw, final_url: current.toString(), status: response.status,
      headers: { 'content-type': responseHeader(response, 'content-type'), 'content-length': responseHeader(response, 'content-length'),
        'cache-control': responseHeader(response, 'cache-control'), 'server': responseHeader(response, 'server'),
        'last-modified': responseHeader(response, 'last-modified'), 'location': responseHeader(response, 'location') },
      method: 'HEAD', body_read: false };
    const bodyText = response.body.slice(0, 100000);
    const pathToCheck = typeof args.path === 'string' && args.path.startsWith('/') ? args.path : '/';
    const lines = bodyText.split(/\r?\n/);
    let active = false;
    const disallow = [];
    for (const line of lines) {
      const clean = line.split('#')[0].trim();
      const colon = clean.indexOf(':');
      if (colon < 0) continue;
      const key = clean.slice(0, colon).trim().toLowerCase();
      const value = clean.slice(colon + 1).trim();
      if (key === 'user-agent') active = value === '*' || value.toLowerCase() === 'heavenzfirelocal';
      else if (active && key === 'disallow' && value) disallow.push(value);
    }
    const blocked = disallow.some(rule => pathToCheck.startsWith(rule));
    return { robots_url: current.toString(), status: response.status, path_checked: pathToCheck,
      allowed_by_disallow_rules: response.status === 404 ? true : !blocked, disallow_rules: disallow.slice(0, 100),
      note: 'robots.txt is guidance, not legal permission; also respect site terms and rate limits' };
  }
  if (name === 'localhost_port_check') {
    const host = String(args.host || '127.0.0.1').toLowerCase();
    const port = Number(args.port);
    if (!isLoopbackHost(host) || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('localhost_and_single_valid_port_required');
    return await new Promise(resolve => {
      const socket = net.createConnection({ host, port });
      const timer = setTimeout(() => { socket.destroy(); resolve({ host, port, open: false, reason: 'timeout' }); }, 1200);
      socket.once('connect', () => { clearTimeout(timer); socket.destroy(); resolve({ host, port, open: true }); });
      socket.once('error', error => { clearTimeout(timer); resolve({ host, port, open: false, reason: error.code || 'connection_error' }); });
    });
  }

  throw new Error('unknown_tool');
}
const RUNTIME_INTEGRITY_FILES = [
  'heavenzfire-mcp.cjs',
  'mcp-integrity-ledger.cjs',
  'mcp-credential.cjs',
  'tool-adapters.cjs',
  'ternary-bridge.cjs',
  'web-browse-fallback.cjs',
  'integration-adapters.cjs',
  '../integrations/registry.json',
  'mcp-oauth-state.cjs',
  'mcp-watchdog.cjs',
  'Start-HeavenzFire-MCP.ps1',
  'Start-HeavenzFire-MCPWatchdog.ps1',
  'Install-HeavenzFire-MCPWatchdogTask.ps1',
  'Revoke-HeavenzFire-MCPKey.ps1',
  'Initialize-HeavenzFire-MCPKey.ps1',
  'Start-HeavenzFire-Bridge.ps1',
  'peerlink-windows.cjs',
  'peerlink-hub.cjs',
  'peerlink-agent.cjs',
  'peerlink-client.cjs',
  'windows-dpapi-provider.cjs',
  'peerlink-key-registry.cjs',
  'peerlink-task-signer.cjs',
  '../LocalOrchestrator/orchestrator.cjs',
  '../LocalOrchestrator/task-ledger.cjs',
  '../LocalOrchestrator/worker-lease-registry.cjs',
  '../LocalOrchestrator/dpapi-approval-verifier.cjs',
  '../LocalOrchestrator/model-pool.json',
  '../QuantumLab/sixteen-role-orchestrator.cjs',
  '../QuantumLab/uf-tcp-policy.cjs',
  '../QuantumLab/quantum-orchestrator-bridge.cjs',
  '../FieldCore/trusted-approval.cjs',
  '../FieldCore/ed25519-approval-broker.cjs',
  '../EgressGateway/strict-local-policy.cjs',
  '../../shared/runtime/bounded-runner.cjs',
  '../../shared/runtime/capacity-governor.cjs',
  '../Dots/dots.cjs',
  '../Dots/dots-core.cjs',
  '../Dots/dots-server.cjs',
  '../Dots/dots-peerlink-worker.cjs',
  '../Dots/Initialize-HeavenzFire-DotsToken.ps1',
  '../Dots/Set-HeavenzFire-DotsWorker.ps1',
  '../BrowserPlatform/server.cjs',
  '../BrowserPlatform/security.cjs',
  '../BrowserPlatform/mcp-transport.cjs',
  '../BrowserPlatform/package.json',
  '../BrowserBridgeMV3/manifest.json',
  '../BrowserBridgeMV3/background.js',
  '../BrowserBridgeMV3/content.js',
  '../BrowserBridgeMV3/server.cjs',
  '../BrowserBridgeMV3/package.json',
  '../BrowserBridgeMV3/package-lock.json',
  '../../tools/watchdog/HeavenzFire-Watchdog.ps1',
  '../../tools/watchdog/Install-HeavenzFire-Watchdog.ps1'
];

function runtimeFingerprint() {
  const files = {};
  for (const relative of RUNTIME_INTEGRITY_FILES) {
    const file = path.join(__dirname, relative);
    const stat = fssync.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink > 1) throw new Error('runtime_source_file_unsafe');
    files[relative] = crypto.createHash('sha256').update(fssync.readFileSync(file)).digest('hex');
  }
  let branch = null;
  let head = null;
  try {
    branch = execFileSync('git', ['-C', ROOT, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8', windowsHide: true }).trim();
    head = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).trim();
  } catch {}
  return { schema: 'heavenzfire.mcp.runtime-fingerprint.v1', branch, head, files };
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return reply(res, 204, {});
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'GET' && url.pathname === '/health') {
    if (!integrityFatal && integrityLedger) {
      try { integrityLedger.verify(); }
      catch { integrityFatal = true; server.close(); vlog('RUNTIME INTEGRITY FAILURE; service closed'); }
    }
    return reply(res, integrityFatal || !integrityLedger ? 503 : 200, { ok: !integrityFatal && !!integrityLedger, service: 'heavenzfire-mcp', protocol: PROTOCOL, version: VERSION, host: HOST, port: PORT, listener: true, credential: { configured: CREDENTIAL.configured, fingerprint: CREDENTIAL.fingerprint }, watchdog: { status: WATCHDOG_STATUS }, uptimeSeconds: Math.floor((Date.now() - STARTED_AT) / 1000), oauth: true, shellEnabled: process.env.HF_MCP_ENABLE_SHELL === '1', scope: process.env.HF_MCP_SCOPE === 'profile' ? 'profile' : 'repository', pid: process.pid, toolCount: TOOLS.length, integrity: integrityLedger ? integrityLedger.status() : null });
  }
  vlog(`${req.method} ${url.pathname}`);
  if (url.pathname.startsWith('/.well-known/oauth') || url.pathname.startsWith('/oauth/')) {
    try { return await handleOAuth(req, res, url); } catch { return reply(res, 400, { error: 'oauth_request_failed' }); }
  }
  if (req.method !== 'POST' || url.pathname !== '/mcp') return reply(res, 404, { error: 'not_found' });
  if (!auth(req)) { vlog('MCP request REJECTED unauthorized'); return reply(res, 401, { error: 'unauthorized' }, { 'www-authenticate': `Bearer resource_metadata="${issuer(req)}/.well-known/oauth-protected-resource"` }); }
  if (integrityFatal || !integrityLedger) return reply(res, 503, { error: 'runtime_integrity_unavailable' });
  try { integrityLedger.verify(); integrityLedger.append('mcp.request', { method: req.method, path: url.pathname }); }
  catch (error) { integrityFatal = true; server.close(); vlog('RUNTIME INTEGRITY FAILURE; service closed'); return reply(res, 503, { error: 'runtime_integrity_verification_failed' }); }
  let msg;
  try { msg = await body(req); } catch { return reply(res, 400, { error: 'invalid_request_body' }); }
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return reply(res, 400, rpcError(msg?.id, -32600, 'Invalid JSON-RPC request'));
  if (msg.method === 'notifications/initialized' || msg.method === 'notifications/cancelled') return res.writeHead(202).end();
  if (msg.method === 'initialize') return reply(res, 200, rpcResult(msg.id, { protocolVersion: PROTOCOL, capabilities: { tools: {}, resources: {}, extensions: { 'io.modelcontextprotocol/ui': {} } }, serverInfo: { name: 'heavenzfire-workstation', version: '0.1.0' }, instructions: "Authenticated access to the configured workstation root. File operations stay within that root. PowerShell execution is disabled unless the local launcher is explicitly started with -EnableShell." }));
  if (msg.method === 'ping') return reply(res, 200, rpcResult(msg.id, {}));

const BROWSER_WIDGET = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{font-family:system-ui;margin:0;background:#0b0b12;color:#eee}header{padding:8px 12px;background:#171724;display:flex;gap:8px;position:sticky;top:0}input{flex:1;min-width:0;padding:8px;border-radius:8px;border:1px solid #444;background:#0b0b12;color:#eee}button{padding:8px 14px;border:0;border-radius:8px;background:#7c3aed;color:#fff}#r{padding:12px;font-size:14px}#r h2{font-size:18px;margin:0 0 8px}#r pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}#r a{color:#c4b5fd;overflow-wrap:anywhere}.meta{color:#aaa;font-size:12px;margin:6px 0 12px}iframe{width:100%;height:420px;border:0;background:#fff}#status{padding:8px 12px;color:#fca5a5;font-size:13px}
</style></head><body>
<header><input id="q" placeholder="Search or enter a URL" aria-label="Search or URL"><button id="go" type="button">Browse</button></header><div id="status" role="status" aria-live="polite">Ready. Enter a URL or search query.</div><main id="r" aria-live="polite"><p>HeavenzFire Browser is ready. Results will appear here as readable text.</p></main><div id="frame"></div>
<script>
const q=document.getElementById('q'),r=document.getElementById('r'),status=document.getElementById('status'),frame=document.getElementById('frame');
function show(d){
 frame.replaceChildren();r.replaceChildren();
 if(!d||typeof d!=='object'){status.textContent='Browse failed: no structured result returned.';r.textContent='No page content was returned.';return;}
 const title=document.createElement('h2');title.textContent=d.title||(d.ok===false?'Page unavailable':'Browse result');r.appendChild(title);
 const meta=document.createElement('div');meta.className='meta';meta.textContent=[d.source||'unknown source',d.status?'HTTP '+d.status:null,d.fallback_used?'fallback route used':null].filter(Boolean).join(' · ');r.appendChild(meta);
 const content=document.createElement('pre');content.textContent=typeof d.text==='string'&&d.text?d.text:(d.error||'No readable text was returned.');r.appendChild(content);
 if(Array.isArray(d.links)&&d.links.length){const heading=document.createElement('h3');heading.textContent='Links';r.appendChild(heading);const list=document.createElement('ul');for(const item of d.links.slice(0,100)){if(item&&item.url&&(item.url.startsWith('http://')||item.url.startsWith('https://'))){const li=document.createElement('li'),a=document.createElement('a');a.href=item.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=item.title||item.url;li.appendChild(a);list.appendChild(li);}}r.appendChild(list);}
 status.textContent=d.ok===false?'Unable to browse this page. Details are shown above.':'Page content loaded.';
 if(d.url)q.value=d.url;
 if(d.iframe_url){const f=document.createElement('iframe');f.title='Optional allowlisted page view';f.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms');f.referrerPolicy='no-referrer';f.loading='lazy';f.src=d.iframe_url;frame.appendChild(f);}
}
async function browse(){
 const value=q.value.trim();if(!value){status.textContent='Enter a URL or search query.';return;}
 status.textContent='Fetching page content…';r.textContent='Loading readable page text…';frame.replaceChildren();
 try{
  if(!window.openai||typeof window.openai.callTool!=='function')throw new Error('Browser tool connection is unavailable.');
  const isUrl=value.startsWith('http://')||value.startsWith('https://')||/^([a-z0-9-]+\.)+[a-z]{2,}([/?#]\S*)?$/i.test(value);
  const result=await window.openai.callTool('web_browse',isUrl?{url:value}:{query:value});
  if(result&&result.isError)throw new Error((result.content||[]).map(x=>x.text||'').join(' ')||'Browse tool returned an error.');
  show(result&&(result.structuredContent||result));
 }catch(error){status.textContent='Browse error: '+String(error.message||error);r.textContent='No page content is available. Retry the URL or use a search query.';}
}
document.getElementById('go').addEventListener('click',browse);
q.addEventListener('keydown',event=>{if(event.key==='Enter')browse();});
function render(){const output=window.openai&&window.openai.toolOutput;if(output)show(output.structuredContent||output);}
window.addEventListener('message',event=>{const data=event.data;if(!data)return;
 if(data.id===1&&(data.result||data.error)){parent.postMessage({jsonrpc:'2.0',method:'ui/notifications/initialized',params:{}},'*');parent.postMessage({jsonrpc:'2.0',method:'ui/notifications/size-changed',params:{width:800,height:720}},'*');}
 if(data.method==='ui/notifications/tool-result'){const result=data.params&&data.params.structuredContent;if(result)show(result);}
});
parent.postMessage({jsonrpc:'2.0',method:'ui/initialize',id:1,params:{protocolVersion:'2026-01-26',appInfo:{name:'HeavenzFire Browser',version:'2.0.0'},appCapabilities:{availableDisplayModes:['inline','fullscreen']}}},'*');
render();
</script></body></html>`;
  if (msg.method === 'resources/list') return reply(res, 200, rpcResult(msg.id, { resources: [{ uri: 'ui://heavenzfire/browser', name: 'HeavenzFire Browser', mimeType: 'text/html;profile=mcp-app' }] }));
  if (msg.method === 'resources/read') return reply(res, 200, rpcResult(msg.id, { contents: [{ uri: 'ui://heavenzfire/browser', mimeType: 'text/html;profile=mcp-app', text: BROWSER_WIDGET, _meta: { ui: { prefersBorder: true, csp: { connectDomains: [], resourceDomains: [], frameDomains: ['https://bing.com','https://*.bing.com','https://google.com','https://*.google.com','https://github.com','https://*.github.com','https://wikipedia.org','https://*.wikipedia.org','https://instagram.com','https://*.instagram.com','https://meta.ai','https://*.meta.ai'] } } } }] }));
  if (msg.method === 'tools/list') return reply(res, 200, rpcResult(msg.id, { tools: TOOLS }));
  if (msg.method === 'tools/call') {
    const a = msg.params?.arguments || {};
    vlog(`GPT TOOL CALL ${msg.params?.name}` + (a.path ? ` path=${a.path}` : '') + (a.command ? ` command=${redactCmd(a.command)}` : '') + (a.content ? ` content_bytes=${Buffer.byteLength(String(a.content))}` : ''));
    try {
      integrityLedger.append('tool.call.started', { name: String(msg.params?.name || 'unknown') });
      const result = await callTool(msg.params?.name, msg.params?.arguments || {});
      integrityLedger.append('tool.call.completed', { name: String(msg.params?.name || 'unknown'), outcome: 'success' });
      return reply(res, 200, rpcResult(msg.id, { content: [{ type: 'text', text: typeof result === 'string' ? result : (result && typeof result.text === 'string' && result.title ? result.title + '\n' + (result.url || '') + '\n\n' + result.text : JSON.stringify(result)) }], structuredContent: result, isError: false }));
    } catch {
      try { if (integrityLedger) integrityLedger.append('tool.call.completed', { name: String(msg.params?.name || 'unknown'), outcome: 'error', code: 'tool_call_failed' }); } catch { integrityFatal = true; server.close(); }
      return reply(res, 200, rpcResult(msg.id, { content: [{ type: 'text', text: 'tool_call_failed' }], isError: true }));
    }
  }
  return reply(res, 200, rpcError(msg.id, -32601, 'Method not found'));
});
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('HF_MCP_PORT_invalid');
if (!['127.0.0.1','::1','localhost'].includes(HOST)) throw new Error('MCP_server_must_bind_loopback');
if (!/^[a-f0-9]{64}$/.test(OWNER_TOKEN_HASH)) throw new Error('owner_credential_missing_or_invalid; run explicit owner credential initialization');
loadOAuthState().then(() => {
  integrityLedger = createIntegrityLedger({ directory: OAUTH_STATE_DIR, key: Buffer.from(OWNER_TOKEN_HASH, 'hex'), allowRecovery: process.env.HF_MCP_INTEGRITY_RECOVERY === '1', allowInitialize: process.env.HF_MCP_INTEGRITY_INITIALIZE === '1' });
  const fingerprint = runtimeFingerprint();
  const baseline = integrityLedger.latest('runtime.baseline');
  if (process.env.HF_MCP_INTEGRITY_REBASELINE === '1') {
    integrityLedger.append('runtime.baseline', { fingerprint });
  } else if (!baseline || JSON.stringify(baseline.details.fingerprint) !== JSON.stringify(fingerprint)) {
    throw new Error('runtime_source_baseline_missing_or_mismatch; use the local -RebaselineIntegrity switch after reviewing and version-controlling the runtime changes');
  }
  integrityLedger.append('runtime.started', { pid: process.pid, protocol: PROTOCOL, toolCount: TOOLS.length, scope: process.env.HF_MCP_SCOPE === 'profile' ? 'profile' : 'repository', fingerprintHash: crypto.createHash('sha256').update(JSON.stringify(fingerprint)).digest('hex') });
  server.listen(PORT, HOST, () => vlog(`HeavenzFire MCP VISIBLE TERMINAL ready on ${HOST}:${PORT} root=${ROOT} shell=${process.env.HF_MCP_ENABLE_SHELL === '1' ? 'ENABLED' : 'disabled'} log=${LOG_FILE}`));
}).catch(error => {
  process.stderr.write('HeavenzFire MCP startup blocked: ' + String(error.message || error) + '\n');
  process.exitCode = 1;
});
process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
