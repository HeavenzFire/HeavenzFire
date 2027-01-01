'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const { chromium } = require('playwright');
const { parseOrigin, validateTarget, assertPublicDns, sameHostFamily, isHttpsRedirectDowngrade } = require('./security.cjs');
const { handleMcp } = require('./mcp-transport.cjs');

const MODE = process.env.HF_BROWSER_MODE || 'local';
const HOST = process.env.HF_BROWSER_HOST || (MODE === 'local' ? '127.0.0.1' : '0.0.0.0');
const PORT = Number(process.env.HF_BROWSER_PORT || 18889);
const TOKEN = process.env.HF_BROWSER_TOKEN || '';
const MAX_SESSIONS = Number(process.env.HF_BROWSER_MAX_SESSIONS || (MODE === 'local' ? 4 : 24));
const SESSION_TTL_MS = Number(process.env.HF_BROWSER_SESSION_TTL_MS || 30 * 60 * 1000);
const ACTION_TIMEOUT_MS = 15000;
const ACTION_THROTTLE_MS = 1500;
const MAX_BODY_BYTES = 64 * 1024;
const sessions = new Map();
let browser;

function configurationError() {
  if (!['local', 'online'].includes(MODE)) return 'HF_BROWSER_MODE must be local or online.';
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) return 'HF_BROWSER_PORT must be a valid TCP port.';
  if (!Number.isInteger(MAX_SESSIONS) || MAX_SESSIONS < 1 || MAX_SESSIONS > 100) return 'HF_BROWSER_MAX_SESSIONS must be between 1 and 100.';
  if (MODE === 'local' && HOST !== '127.0.0.1' && HOST !== '::1') return 'Local mode must bind to loopback only.';
  if (MODE === 'online' && (HOST === '127.0.0.1' || HOST === '::1' || TOKEN.length < 32)) return 'Online mode requires a non-loopback bind address and an HF_BROWSER_TOKEN of at least 32 characters. Put TLS in front of this service using a trusted reverse proxy.';
  return null;
}

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(body);
}

function authorized(req) {
  if (!TOKEN) return MODE === 'local';
  const supplied = req.headers.authorization || '';
  const expected = Buffer.from('Bearer ' + TOKEN);
  const actual = Buffer.from(supplied);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

async function readJson(req) {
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

function safeSession(session) {
  return { id: session.id, mode: MODE, createdAt: session.createdAt, lastUsedAt: session.lastUsedAt, url: session.page.url(), title: session.pageTitle || '' };
}

async function guardRequest(session, route) {
  const request = route.request();
  const requestUrl = request.url();
  let parsed;
  try { parsed = validateTarget(requestUrl, session.allowedOrigins, MODE); }
  catch { return route.abort('blockedbyclient'); }
  // Every frame and subresource uses the same exact-origin allowlist. There is
  // intentionally no separate frameDomains expansion surface.
  const redirectedFrom = request.redirectedFrom();
  if (redirectedFrom) {
    let previous;
    try { previous = new URL(redirectedFrom.url()); }
    catch { return route.abort('blockedbyclient'); }
    if (isHttpsRedirectDowngrade(previous, parsed) || !sameHostFamily(previous, parsed)) {
      return route.abort('blockedbyclient');
    }
  }
  if (MODE === 'online') {
    try { await assertPublicDns(parsed.hostname); }
    catch { return route.abort('blockedbyclient'); }
  }
  return route.continue();
}

async function createSession(input) {
  if (sessions.size >= MAX_SESSIONS) throw Object.assign(new Error('Browser session capacity reached.'), { status: 429 });
  if (!input || !Array.isArray(input.allowedOrigins) || input.allowedOrigins.length < 1 || input.allowedOrigins.length > 20) throw Object.assign(new Error('allowedOrigins must contain 1-20 exact origins.'), { status: 400 });
  const origins = new Set(input.allowedOrigins.map(parseOrigin));
  const session = { id: crypto.randomBytes(18).toString('base64url'), createdAt: new Date().toISOString(), lastUsedAt: Date.now(), lastActionAt: 0, allowedOrigins: origins, context: null, page: null, pageTitle: '' };
  try {
    session.context = await browser.newContext({ acceptDownloads: false, serviceWorkers: 'block', ignoreHTTPSErrors: false });
    await session.context.route('**/*', route => guardRequest(session, route));
    session.context.on('page', page => {
      page.on('dialog', dialog => dialog.dismiss().catch(() => {}));
      page.on('framenavigated', frame => { if (frame === page.mainFrame()) page.title().then(title => { session.pageTitle = title; }).catch(() => {}); });
    });
    session.page = await session.context.newPage();
    session.page.setDefaultTimeout(ACTION_TIMEOUT_MS);
    sessions.set(session.id, session);
    if (input.startUrl) {
      const target = validateTarget(input.startUrl, origins, MODE);
      if (MODE === 'online') await assertPublicDns(target.hostname);
      await session.page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: ACTION_TIMEOUT_MS });
    }
    return session;
  } catch (error) {
    sessions.delete(session.id);
    if (session.context) await session.context.close().catch(() => {});
    throw error;
  }
}

function getSession(id) {
  const session = sessions.get(id);
  if (!session) throw Object.assign(new Error('Browser session not found.'), { status: 404 });
  session.lastUsedAt = Date.now();
  return session;
}

async function perform(session, action) {
  if (!action || typeof action !== 'object' || typeof action.type !== 'string') throw Object.assign(new Error('Action type is required.'), { status: 400 });
  const now = Date.now();
  const elapsed = now - (session.lastActionAt || 0);
  if (session.lastActionAt && elapsed < ACTION_THROTTLE_MS) {
    throw Object.assign(new Error('Browser action throttled; wait before issuing another action.'), {
      status: 429,
      code: 'browser_action_throttled',
      retryAfterMs: ACTION_THROTTLE_MS - elapsed
    });
  }
  session.lastActionAt = now;
  const page = session.page;
  const selector = typeof action.selector === 'string' && action.selector.length <= 1000 ? action.selector : null;
  switch (action.type) {
    case 'navigate': {
      const target = validateTarget(action.url, session.allowedOrigins, MODE);
      if (MODE === 'online') await assertPublicDns(target.hostname);
      await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: ACTION_TIMEOUT_MS });
      break;
    }
    case 'click':
      if (!selector) throw Object.assign(new Error('A selector of at most 1000 characters is required.'), { status: 400 });
      await page.locator(selector).first().click({ timeout: ACTION_TIMEOUT_MS });
      break;
    case 'fill':
      if (!selector || typeof action.value !== 'string' || action.value.length > 10000) throw Object.assign(new Error('fill requires a selector and value no longer than 10000 characters.'), { status: 400 });
      await page.locator(selector).first().fill(action.value, { timeout: ACTION_TIMEOUT_MS });
      break;
    case 'press':
      if (!selector || typeof action.key !== 'string' || action.key.length > 40) throw Object.assign(new Error('press requires a selector and key.'), { status: 400 });
      await page.locator(selector).first().press(action.key, { timeout: ACTION_TIMEOUT_MS });
      break;
    case 'scroll':
      await page.mouse.wheel(Number(action.deltaX || 0), Number(action.deltaY || 600));
      break;
    case 'back':
      await page.goBack({ waitUntil: 'domcontentloaded', timeout: ACTION_TIMEOUT_MS }).catch(() => null);
      break;
    case 'forward':
      await page.goForward({ waitUntil: 'domcontentloaded', timeout: ACTION_TIMEOUT_MS }).catch(() => null);
      break;
    case 'reload':
      await page.reload({ waitUntil: 'domcontentloaded', timeout: ACTION_TIMEOUT_MS });
      break;
    case 'snapshot': {
      const text = await page.locator('body').innerText({ timeout: ACTION_TIMEOUT_MS }).catch(() => '');
      return { url: page.url(), title: await page.title(), text: text.slice(0, 30000) };
    }
    case 'screenshot': {
      const image = await page.screenshot({ type: 'jpeg', quality: 65, fullPage: false, timeout: ACTION_TIMEOUT_MS });
      return { mimeType: 'image/jpeg', base64: image.toString('base64'), url: page.url(), title: await page.title() };
    }
    default:
      throw Object.assign(new Error('Unsupported action. Use navigate, click, fill, press, scroll, back, forward, reload, snapshot, or screenshot.'), { status: 400 });
  }
  return { url: page.url(), title: await page.title() };
}

async function route(req, res) {
  const hostHeader = String(req.headers.host || '').toLowerCase();
  if (MODE === 'local') {
    const expectedHosts = new Set([
      '127.0.0.1:' + PORT,
      'localhost:' + PORT,
      '[::1]:' + PORT
    ]);
    if (!expectedHosts.has(hostHeader)) return send(res, 403, { error: 'loopback_host_required' });
    const origin = req.headers.origin;
    const allowedOrigins = new Set([
      'http://127.0.0.1:' + PORT,
      'http://localhost:' + PORT,
      'http://[::1]:' + PORT
    ]);
    if (origin && !allowedOrigins.has(origin)) return send(res, 403, { error: 'origin_not_allowed' });
  }
  if (req.method === 'POST' && !String(req.headers['content-type'] || '').toLowerCase().includes('application/json')) {
    return send(res, 415, { error: 'application_json_required' });
  }
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, service: 'heavenzfire-browser-platform', mode: MODE, sessions: sessions.size });
  if (!authorized(req)) return send(res, 401, { error: 'Unauthorized.' });
  if (url.pathname === '/mcp') return handleMcp(req, res, {
    createSession,
    getSession,
    perform,
    safeSession,
    listSessions: () => [...sessions.values()].map(safeSession),
    closeSession: async session => { await session.context.close(); sessions.delete(session.id); }
  });
  if (req.method === 'GET' && url.pathname === '/v1/tools') return send(res, 200, { tools: ['browser_create_session', 'browser_list_sessions', 'browser_close_session', 'browser_navigate', 'browser_click', 'browser_fill', 'browser_press', 'browser_scroll', 'browser_back', 'browser_forward', 'browser_reload', 'browser_snapshot', 'browser_screenshot'] });
  if (req.method === 'GET' && url.pathname === '/v1/sessions') return send(res, 200, { sessions: [...sessions.values()].map(safeSession) });
  if (req.method === 'POST' && url.pathname === '/v1/sessions') {
    const session = await createSession(await readJson(req));
    return send(res, 201, { session: safeSession(session) });
  }
  const match = url.pathname.match(/^\/v1\/sessions\/([A-Za-z0-9_-]+)(?:\/(actions))?$/);
  if (match) {
    const session = getSession(match[1]);
    if (req.method === 'DELETE' && !match[2]) {
      await session.context.close(); sessions.delete(session.id);
      return send(res, 200, { closed: true, id: session.id });
    }
    if (req.method === 'POST' && match[2]) {
      const result = await perform(session, await readJson(req));
      return send(res, 200, { result });
    }
  }
  return send(res, 404, { error: 'Route not found.' });
}

async function start() {
  const invalid = configurationError();
  if (invalid) throw new Error(invalid);
  browser = await chromium.launch({ headless: true, args: ['--disable-dev-shm-usage', '--no-first-run'] });
  const server = http.createServer((req, res) => {
    route(req, res).catch(error => send(res, error.status || 500, { error: error.message || 'Internal browser service error.' }));
  });
  server.requestTimeout = 20000;
  server.headersTimeout = 10000;
  server.listen(PORT, HOST, () => process.stdout.write('HeavenzFire Browser Platform listening on http://' + HOST + ':' + PORT + ' (' + MODE + ')\n'));
  const cleanup = async () => {
    server.close();
    for (const session of sessions.values()) await session.context.close().catch(() => {});
    sessions.clear();
    if (browser) await browser.close().catch(() => {});
  };
  process.once('SIGINT', cleanup);
  process.once('SIGTERM', cleanup);
  const reaper = setInterval(async () => {
    const cutoff = Date.now() - SESSION_TTL_MS;
    for (const session of sessions.values()) if (session.lastUsedAt < cutoff) {
      sessions.delete(session.id);
      await session.context.close().catch(() => {});
    }
  }, Math.min(60000, SESSION_TTL_MS));
  reaper.unref();
  return server;
}

if (require.main === module) start().catch(error => { process.stderr.write(error.message + '\n'); process.exitCode = 1; });

module.exports = { configurationError, start, perform };
