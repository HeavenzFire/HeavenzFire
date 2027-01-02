'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { spawn, spawnSync } = require('node:child_process');
const readline = require('node:readline');
const ROOT = path.resolve(__dirname, '..');
const MIN_NODE = [20, 18, 0];
const MAX_RPC_FRAME = 65536;
const SECRET_ENV_KEYS = ['GEMINI_API_KEY', 'HF_BRIDGE_TOKEN', 'HF_BROWSER_TOKEN', 'HF_MCP_TOKEN', 'HF_MCP_TOKEN_HASH', 'HF_ONLINE_FLEET_TOKEN', 'GITHUB_TOKEN', 'GH_TOKEN'];

function launchError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}
function isPlaceholder(value) {
  return typeof value === 'string' && /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(value);
}
function configuredValue(env, name, fallback) {
  const value = env[name];
  return typeof value !== 'string' || value.length === 0 || isPlaceholder(value) ? fallback : value;
}
function versionAtLeast(actual, minimum = MIN_NODE) {
  const parts = String(actual).split('.').map(value => Number.parseInt(value, 10));
  if (parts.length < 2 || parts.some(value => !Number.isFinite(value))) return false;
  for (let index = 0; index < minimum.length; index += 1) {
    const current = parts[index] || 0;
    if (current > minimum[index]) return true;
    if (current < minimum[index]) return false;
  }
  return true;
}
function assertNodeVersion(version) {
  if (!versionAtLeast(version)) throw launchError('NODE_VERSION_UNSUPPORTED', 'Node.js 20.18.0 or later is required by the HeavenzFire local tool launchers.');
}
function validatePort(value, name, fallback) {
  const raw = typeof value === 'string' && value.length > 0 && !isPlaceholder(value) ? value : String(fallback);
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw launchError('PORT_INVALID', name + ' must be an integer from 1 to 65535.');
  return port;
}
function stripUnneededSecrets(env, preserve = []) {
  const clean = { ...env };
  for (const name of SECRET_ENV_KEYS) if (!preserve.includes(name)) delete clean[name];
  return clean;
}
function createLaunchPlan(serverName, options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const root = path.resolve(options.root || ROOT);
  assertNodeVersion(options.nodeVersion || process.versions.node);

  if (serverName === 'knowledge') {
    const cloudFallback = configuredValue(env, 'HEAVENZFIRE_CLOUD_FALLBACK', '0');
    if (!['0', '1'].includes(cloudFallback)) throw launchError('CLOUD_FALLBACK_VALUE_INVALID', 'HEAVENZFIRE_CLOUD_FALLBACK must be 0 or 1.');
    const preserve = cloudFallback === '1' ? ['GEMINI_API_KEY'] : [];
    if (cloudFallback === '1' && !configuredValue(env, 'GEMINI_API_KEY', '')) {
      throw launchError('GEMINI_KEY_REQUIRED', 'Cloud fallback is explicitly enabled but GEMINI_API_KEY is absent from the local process environment.');
    }
    const childEnv = stripUnneededSecrets(env, preserve);
    childEnv.HEAVENZFIRE_CORPUS_ROOT = configuredValue(env, 'HEAVENZFIRE_CORPUS_ROOT', path.join(root, 'knowledge_corpus'));
    childEnv.HEAVENZFIRE_KNOWLEDGE_DB = configuredValue(env, 'HEAVENZFIRE_KNOWLEDGE_DB', path.join(root, 'data', 'knowledge.sqlite3'));
    childEnv.HEAVENZFIRE_EVIDENCE_LEDGER = configuredValue(env, 'HEAVENZFIRE_EVIDENCE_LEDGER', path.join(root, 'data', 'knowledge-ledger.jsonl'));
    childEnv.QDRANT_URL = configuredValue(env, 'QDRANT_URL', 'http://127.0.0.1:6333');
    childEnv.LLAMA_BASE_URL = configuredValue(env, 'LLAMA_BASE_URL', 'http://127.0.0.1:8080');
    childEnv.LLAMA_MODEL = configuredValue(env, 'LLAMA_MODEL', 'local');
    childEnv.LLAMA_MODEL_SHA256 = configuredValue(env, 'LLAMA_MODEL_SHA256', '');
    childEnv.HEAVENZFIRE_CLOUD_FALLBACK = cloudFallback;
    return {
      name: serverName, kind: 'direct',
      command: configuredValue(env, 'HF_PYTHON_COMMAND', platform === 'win32' ? 'python' : 'python3'),
      args: ['-m', 'capability_independence.knowledge_mcp'], cwd: root, env: childEnv
    };
  }

  if (serverName === 'browser') {
    const extensionId = configuredValue(env, 'HF_EXTENSION_ID', '');
    const token = configuredValue(env, 'HF_BRIDGE_TOKEN', '');
    if (!/^[a-p]{32}$/.test(extensionId) || Buffer.byteLength(token, 'utf8') < 32) {
      throw launchError('BROWSER_PAIRING_REQUIRED', 'BrowserBridge requires the exact unpacked Chrome extension ID and matching 32+ byte secret saved in Extension Options. Complete local pairing, then provide both values through the MCP host process environment. No pairing credential is generated or stored by this launcher.');
    }
    const port = validatePort(env.HF_BRIDGE_PORT, 'HF_BRIDGE_PORT', 18796);
    const cdpEndpoint = configuredValue(env, 'HF_CDP_ENDPOINT', 'http://127.0.0.1:9222/json/version');
    let cdpUrl;
    try { cdpUrl = new URL(cdpEndpoint); }
    catch { throw launchError('CDP_ENDPOINT_INVALID', 'HF_CDP_ENDPOINT must be a loopback HTTP URL.'); }
    if (cdpUrl.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(cdpUrl.hostname)) {
      throw launchError('CDP_ENDPOINT_NOT_LOOPBACK', 'HF_CDP_ENDPOINT must remain on loopback HTTP; remote CDP endpoints are rejected.');
    }
    const serverPath = path.join(root, 'UnifiedField', 'BrowserBridgeMV3', 'server.cjs');
    const childEnv = stripUnneededSecrets(env);
    delete childEnv.GEMINI_API_KEY;
    childEnv.HF_EXTENSION_ID = extensionId;
    childEnv.HF_BRIDGE_TOKEN = token;
    childEnv.HF_BRIDGE_PORT = String(port);
    childEnv.HF_CDP_ENDPOINT = cdpUrl.toString();
    return { name: serverName, kind: 'direct', command: process.execPath, args: [serverPath], serverPath, cwd: path.dirname(serverPath), env: childEnv };
  }

  if (serverName === 'browser-platform') {
    const port = validatePort(env.HF_BROWSER_PORT, 'HF_BROWSER_PORT', 18889);
    const serverPath = path.join(root, 'UnifiedField', 'BrowserPlatform', 'server.cjs');
    const childEnv = stripUnneededSecrets(env);
    delete childEnv.GEMINI_API_KEY;
    delete childEnv.HF_BROWSER_TOKEN;
    childEnv.HF_BROWSER_MODE = 'local';
    childEnv.HF_BROWSER_HOST = '127.0.0.1';
    childEnv.HF_BROWSER_PORT = String(port);
    return {
      name: serverName, kind: 'browser-platform-proxy',
      command: process.execPath, args: [serverPath], serverPath, cwd: path.dirname(serverPath),
      env: childEnv, port, baseUrl: 'http://127.0.0.1:' + port
    };
  }
  throw launchError('SERVER_UNKNOWN', 'Unknown HeavenzFire MCP server. Choose knowledge, browser, or browser-platform.');
}
function verifyDirectDependencies(plan) {
  if (plan.name === 'browser') {
    try { require.resolve('ws', { paths: [plan.cwd] }); }
    catch { throw launchError('BROWSER_BRIDGE_DEPENDENCY_MISSING', 'BrowserBridge dependencies are missing. Run npm ci --prefix UnifiedField/BrowserBridgeMV3 from the repository root; the launcher will not install packages automatically.'); }
  }
  if (plan.name === 'knowledge') {
    const result = spawnSync(plan.command, ['-c', 'import fastmcp'], { cwd: plan.cwd, env: plan.env, encoding: 'utf8', windowsHide: true });
    if (result.error) throw launchError('KNOWLEDGE_PYTHON_NOT_FOUND', 'The configured Python executable could not be started. Set HF_PYTHON_COMMAND to an interpreter containing requirements-knowledge.txt.');
    if (result.status !== 0) throw launchError('KNOWLEDGE_DEPENDENCY_MISSING', 'FastMCP is not installed in the selected Python environment. Run python -m pip install -r requirements-knowledge.txt; the launcher will not install packages or access the network automatically.');
  }
}
function verifyBrowserPlatformDependencies(plan) {
  let playwright;
  try { playwright = createRequire(path.join(plan.cwd, 'package.json'))('playwright'); }
  catch { throw launchError('BROWSER_PLATFORM_DEPENDENCY_MISSING', 'Browser Platform dependencies are missing. Run UnifiedField/BrowserPlatform/Install-HeavenzFire-Browser.ps1 locally; the launcher will not install packages or browser binaries automatically.'); }
  if (!fs.existsSync(playwright.chromium.executablePath())) {
    throw launchError('BROWSER_PLATFORM_CHROMIUM_MISSING', 'Playwright Chromium is not installed. Run UnifiedField/BrowserPlatform/Install-HeavenzFire-Browser.ps1 locally; no browser download is started by this launcher.');
  }
}
function launchDirect(plan) {
  verifyDirectDependencies(plan);
  const child = spawn(plan.command, plan.args, { cwd: plan.cwd, env: plan.env, stdio: 'inherit', windowsHide: true });
  child.once('error', error => {
    process.stderr.write('HEAVENZFIRE_MCP_CHILD_START_FAILED=' + (error.code || 'unknown') + '\n');
    process.exitCode = 1;
  });
  child.once('exit', (code, signal) => { process.exitCode = Number.isInteger(code) ? code : (signal ? 1 : 0); });
  const stop = signal => { if (child.exitCode === null && !child.killed) child.kill(signal); };
  process.once('SIGINT', () => stop('SIGINT'));
  process.once('SIGTERM', () => stop('SIGTERM'));
}
async function readPlatformHealth(plan) {
  let response;
  try { response = await fetch(plan.baseUrl + '/health'); } catch { return null; }
  if (!response.ok) throw launchError('BROWSER_PLATFORM_PORT_CONFLICT', 'The selected loopback browser port is occupied by a service that did not return the HeavenzFire health contract.');
  let health;
  try { health = await response.json(); }
  catch { throw launchError('BROWSER_PLATFORM_HEALTH_INVALID', 'The selected loopback browser port returned invalid health JSON.'); }
  if (health?.ok !== true || health.service !== 'heavenzfire-browser-platform' || health.mode !== 'local') {
    throw launchError('BROWSER_PLATFORM_PORT_CONFLICT', 'The selected loopback port is not running the expected local HeavenzFire Browser Platform. The launcher will not replace it.');
  }
  return health;
}
function waitForPlatformReady(child, port) {
  return new Promise((resolve, reject) => {
    let buffered = '';
    let settled = false;
    const finish = error => {
      if (settled) return;
      settled = true;
      child.stdout.off('data', onData);
      child.off('error', onError);
      child.off('exit', onExit);
      if (error) reject(error); else resolve();
    };
    const onData = chunk => {
      buffered += chunk.toString('utf8');
      const lines = buffered.split(/\r?\n/);
      buffered = lines.pop() || '';
      const ready = 'HeavenzFire Browser Platform listening on http://127.0.0.1:' + port + ' (local)';
      if (lines.some(line => line.trim() === ready)) finish();
    };
    const onError = error => finish(launchError('BROWSER_PLATFORM_START_FAILED', 'Browser Platform process could not start: ' + (error.code || 'unknown') + '.'));
    const onExit = code => finish(launchError('BROWSER_PLATFORM_START_FAILED', 'Browser Platform exited before reporting its loopback listener (exit ' + code + ').'));
    child.stdout.on('data', onData);
    child.once('error', onError);
    child.once('exit', onExit);
  });
}
function jsonRpcError(message, code, detail) {
  if (!Object.prototype.hasOwnProperty.call(message || {}, 'id')) return null;
  return { jsonrpc: '2.0', id: message.id, error: { code, message: detail } };
}
async function forwardMcpMessage(endpoint, message, fetchImpl = fetch) {
  const hasId = Object.prototype.hasOwnProperty.call(message || {}, 'id');
  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-03-26' },
      body: JSON.stringify(message)
    });
    if (response.status === 202 && !hasId) return null;
    if (!response.ok) return jsonRpcError(message, -32000, 'Browser Platform HTTP MCP returned status ' + response.status + '.');
    const body = await response.text();
    if (!body.trim()) return null;
    return JSON.parse(body);
  } catch { return jsonRpcError(message, -32000, 'Browser Platform MCP transport is unavailable.'); }
}
async function launchBrowserPlatform(plan) {
  let child = null;
  const existing = await readPlatformHealth(plan);
  if (!existing) {
    verifyBrowserPlatformDependencies(plan);
    child = spawn(plan.command, plan.args, { cwd: plan.cwd, env: plan.env, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
    try {
      await waitForPlatformReady(child, plan.port);
      const health = await readPlatformHealth(plan);
      if (!health) throw launchError('BROWSER_PLATFORM_START_FAILED', 'Browser Platform announced startup but did not pass its loopback health check.');
    } catch (error) {
      if (child.exitCode === null && !child.killed) child.kill('SIGTERM');
      throw error;
    }
  }
  let closing = false;
  const cleanup = () => {
    if (closing) return;
    closing = true;
    if (child && child.exitCode === null && !child.killed) child.kill('SIGTERM');
  };
  const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  const onInterrupt = () => { cleanup(); input.close(); };
  process.once('SIGINT', onInterrupt);
  process.once('SIGTERM', onInterrupt);
  input.on('line', async line => {
    if (Buffer.byteLength(line, 'utf8') > MAX_RPC_FRAME) {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'MCP request exceeds the 64 KiB frame limit.' } }) + '\n');
      return;
    }
    let message;
    try { message = JSON.parse(line); }
    catch {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON-RPC request.' } }) + '\n');
      return;
    }
    const response = await forwardMcpMessage(plan.baseUrl + '/mcp', message);
    if (response) process.stdout.write(JSON.stringify(response) + '\n');
  });
  input.once('close', () => {
    cleanup();
    process.removeListener('SIGINT', onInterrupt);
    process.removeListener('SIGTERM', onInterrupt);
  });
  if (child) child.once('exit', code => {
    if (!closing) {
      process.stderr.write('HEAVENZFIRE_BROWSER_PLATFORM_EXITED=' + code + '\n');
      process.exitCode = Number.isInteger(code) ? code : 1;
      input.close();
    }
  });
}
async function main(argv) {
  const plan = createLaunchPlan(argv[0]);
  if (plan.kind === 'browser-platform-proxy') await launchBrowserPlatform(plan);
  else launchDirect(plan);
}
if (require.main === module) main(process.argv.slice(2)).catch(error => {
  process.stderr.write('HEAVENZFIRE_MCP_LAUNCH=BLOCKED\n' + (error.code || 'LAUNCH_ERROR') + ': ' + error.message + '\n');
  process.exitCode = 78;
});
module.exports = { createLaunchPlan, configuredValue, isPlaceholder, versionAtLeast, forwardMcpMessage, readPlatformHealth, verifyDirectDependencies };
