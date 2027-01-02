'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createDevtoolsSnapshotStore } = require('./devtools-snapshot-store.cjs');

const HOST = '127.0.0.1';
const PORT = Number(process.env.HF_DEVTOOLS_PORT || 18995);
const EXTENSION_ORIGIN = process.env.HF_DEVTOOLS_EXTENSION_ORIGIN ||
  'chrome-extension://kdibjialfkpgkikfipippbapjllenfik';
const LOCAL_ORIGIN = 'http://' + HOST + ':' + PORT;
const DATA_ROOT = process.env.HF_DEVTOOLS_SNAPSHOT_ROOT ||
  path.join(process.env.USERPROFILE || os.homedir(), 'HeavenzFire', '144A', 'devtools');
const SNAPSHOT_PATH = path.join(DATA_ROOT, 'latest-snapshot.json');
const INFERENCE_URL = process.env.HF_BROWSER_INTELLIGENCE_INFERENCE_URL || 'http://127.0.0.1:11820/v1/chat/completions';
const INFERENCE_MODEL = process.env.HF_BROWSER_INTELLIGENCE_MODEL || 'heavenzfire-unified';
const STATIC_FILES = new Map([
  ['', ['index.html', 'text/html; charset=utf-8']],
  ['index.html', ['index.html', 'text/html; charset=utf-8']],
  ['styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['core.js', ['core.js', 'text/javascript; charset=utf-8']],
  ['hub.js', ['hub.js', 'text/javascript; charset=utf-8']],
  ['ui.js', ['ui.js', 'text/javascript; charset=utf-8']],
  ['sw.js', ['sw.js', 'text/javascript; charset=utf-8']]
]);
function validateInferenceUrl(value) {
  const url = new URL(value);
  const host = url.hostname.replace('[', '').replace(']', '').toLowerCase();
  if (url.protocol !== 'http:' || !['127.0.0.1', '::1'].includes(host) ||
      url.username || url.password || url.search || url.hash) {
    throw new TypeError('Browser Intelligence inference upstream must be a plain HTTP loopback URL.');
  }
  return url;
}
function validateInferencePayload(input, defaultModel = INFERENCE_MODEL) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Inference payload must be an object.');
  if (!Array.isArray(input.messages) || input.messages.length < 1 || input.messages.length > 40) {
    throw new TypeError('Inference requires 1 to 40 messages.');
  }
  let total = 0;
  const messages = input.messages.map(message => {
    if (!message || !['system', 'user', 'assistant'].includes(message.role) ||
        typeof message.content !== 'string' || !message.content.trim() || message.content.length > 20000) {
      throw new TypeError('Each message requires an allowed role and 1 to 20000 content characters.');
    }
    total += message.content.length;
    return { role: message.role, content: message.content };
  });
  if (total > 80000) throw new RangeError('Inference content exceeds the 80000 character limit.');
  return {
    model: typeof input.model === 'string' && input.model.trim().length > 0 && input.model.length <= 200 ? input.model.trim() : defaultModel,
    messages,
    stream: true,
    ...(Number.isFinite(input.temperature) ? { temperature: Math.max(0, Math.min(2, input.temperature)) } : {}),
    ...(Number.isInteger(input.max_tokens) ? { max_tokens: Math.max(1, Math.min(8192, input.max_tokens)) } : {})
  };
}
const EVENTS_PATH = path.join(DATA_ROOT, 'events.jsonl');
function readBody(req, maxBytes = 1500000) {
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    let settled = false;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        settled = true;
        reject(new Error('Request exceeds the 1.5 MB limit.'));
        req.destroy();
        return;
      }
      data += chunk;
    });
    req.on('end', () => {
      if (settled) return;
      try { resolve(JSON.parse(data || '{}')); }
      catch { reject(new Error('Request body must be valid JSON.')); }
    });
    req.on('error', error => { if (!settled) reject(error); });
  });
}
function createDevtoolsSnapshotServer(options = {}) {
  const host = options.host || HOST;
  const port = Number.isInteger(options.port) ? options.port : PORT;
  const extensionOrigin = options.extensionOrigin || EXTENSION_ORIGIN;
  const snapshotPath = options.snapshotPath || SNAPSHOT_PATH;
  const eventsPath = options.eventsPath || EVENTS_PATH;
  const dataRoot = path.dirname(snapshotPath);
  const snapshotStore = createDevtoolsSnapshotStore(snapshotPath);
  const inferenceUrl = validateInferenceUrl(options.inferenceUrl || INFERENCE_URL);
  const inferenceModel = options.inferenceModel || INFERENCE_MODEL;
  const staticRoot = path.resolve(options.staticRoot || path.join(__dirname, 'intelligence'));

  function reply(res, status, payload) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': extensionOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin'
    });
    res.end(JSON.stringify(payload));
  }

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin || '';
    if (origin && origin !== extensionOrigin && origin !== 'http://' + host + ':' + port) {
      return reply(res, 403, { ok: false, error: 'Origin is not authorized.' });
    }
    if (req.method === 'OPTIONS') {
      if (origin !== extensionOrigin) return reply(res, 403, { ok: false, error: 'Extension origin required.' });
      res.writeHead(204, {
        'Access-Control-Allow-Origin': extensionOrigin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '300',
        'Vary': 'Origin'
      });
      return res.end();
    }

    const pathname = new URL(req.url, 'http://' + host + ':' + port).pathname;
    if (req.method === 'GET' && (pathname === '/intelligence' || pathname.startsWith('/intelligence/'))) {
      const relative = pathname === '/intelligence' || pathname === '/intelligence/'
        ? '' : pathname.slice('/intelligence/'.length);
      const asset = STATIC_FILES.get(relative);
      if (!asset) return reply(res, 404, { ok: false, error: 'Browser Intelligence asset not found.' });
      const filePath = path.resolve(staticRoot, asset[0]);
      if (!filePath.startsWith(staticRoot + path.sep)) return reply(res, 403, { ok: false, error: 'Asset path is outside the application root.' });
      try {
        const body = fs.readFileSync(filePath);
        res.writeHead(200, {
          'Content-Type': asset[1],
          'Cache-Control': relative === '' || relative === 'index.html' || relative === 'sw.js' ? 'no-cache' : 'public, max-age=300',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer'
        });
        return res.end(body);
      } catch {
        return reply(res, 404, { ok: false, error: 'Browser Intelligence asset is not installed.' });
      }
    }
    if (req.method === 'POST' && pathname === '/api/inf') {
      if (origin !== 'http://' + host + ':' + port) return reply(res, 403, { ok: false, error: 'Inference requires the same-origin local Browser Intelligence UI.' });
      let payload;
      try {
        const raw = await readBody(req, 120000);
        payload = validateInferencePayload(raw, inferenceModel);
      } catch (error) {
        return reply(res, 400, { ok: false, error: String(error.message || error).slice(0, 220) });
      }
      const controller = new AbortController();
      const abort = () => controller.abort('browser_client_disconnected');
      req.on('aborted', abort);
      res.on('close', () => { if (!res.writableEnded) abort(); });
      try {
        const upstream = await fetch(inferenceUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'text/event-stream, application/json' },
          body: JSON.stringify(payload),
          cache: 'no-store',
          redirect: 'error',
          signal: controller.signal
        });
        if (!upstream.ok || !upstream.body) {
          const detail = (await upstream.text().catch(() => '')).slice(0, 1200);
          return reply(res, 502, { ok: false, error: 'Local inference upstream returned HTTP ' + upstream.status, detail });
        }
        res.writeHead(200, {
          'Content-Type': upstream.headers.get('content-type') || 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'X-Accel-Buffering': 'no'
        });
        const reader = upstream.body.getReader();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.length && !res.write(Buffer.from(value))) {
            await new Promise(resolve => res.once('drain', resolve));
          }
        }
        return res.end();
      } catch (error) {
        if (controller.signal.aborted) return;
        if (!res.headersSent) return reply(res, 503, { ok: false, error: 'Local inference upstream is unavailable.', detail: String(error.message || error).slice(0, 180) });
        return res.destroy(error);
      }
    }
    if (req.method === 'GET' && pathname === '/health') {
      return reply(res, 200, {
        ok: true,
        service: 'heavenzfire-devtools-snapshot-bridge',
        host,
        port,
        extensionOrigin,
        storage: 'local-only',
        inference_upstream: inferenceUrl,
        inference_model: inferenceModel,
        schema: 'heavenzfire.devtools-snapshot.v1'
      });
    }
    if (req.method === 'POST' && pathname === '/api/devtools/snapshot') {
      if (origin !== extensionOrigin) {
        return reply(res, 403, { ok: false, error: 'Snapshot writes require the pinned HeavenzFire extension origin.' });
      }
      let input;
      try { input = await readBody(req); }
      catch (error) { return reply(res, 400, { ok: false, error: String(error.message || error).slice(0, 180) }); }
      try {
        const saved = snapshotStore.save(input);
        const snapshot = snapshotStore.read();
        fs.mkdirSync(dataRoot, { recursive: true });
        fs.appendFileSync(eventsPath, JSON.stringify({
          schema: 'heavenzfire.devtools-event.v1',
          timestamp: new Date().toISOString(),
          type: 'DevToolsSnapshotStored',
          details: {
            digest: saved.digest,
            bytes: saved.bytes,
            resourceCount: (snapshot.resources || []).length,
            requestCount: (snapshot.requests || []).length,
            sourceIncluded: !!snapshot.source
          }
        }) + '\n', 'utf8');
        return reply(res, 201, { ok: true, ...saved });
      } catch (error) {
        return reply(res, 400, { ok: false, error: String(error.message || error).slice(0, 240) });
      }
    }
    if (req.method === 'GET' && pathname === '/api/devtools/snapshot') {
      if (origin && origin !== 'http://' + host + ':' + port) {
        return reply(res, 403, { ok: false, error: 'Snapshot reads are restricted to local assistant access.' });
      }
      try {
        const snapshot = snapshotStore.read();
        if (!snapshot) return reply(res, 404, { ok: false, error: 'No DevTools snapshot has been shared.' });
        return reply(res, 200, { ok: true, snapshot });
      } catch (error) {
        return reply(res, 500, { ok: false, error: String(error.message || error).slice(0, 240) });
      }
    }
    if (req.method === 'GET' && pathname === '/api/devtools/events') {
      if (origin && origin !== 'http://' + host + ':' + port) {
        return reply(res, 403, { ok: false, error: 'Event reads are restricted to local assistant access.' });
      }
      try {
        const lines = fs.existsSync(eventsPath)
          ? fs.readFileSync(eventsPath, 'utf8').trim().split(/\r?\n/).filter(Boolean).slice(-100)
          : [];
        return reply(res, 200, { ok: true, events: lines.map(line => JSON.parse(line)) });
      } catch (error) {
        return reply(res, 500, { ok: false, error: String(error.message || error).slice(0, 180) });
      }
    }
    return reply(res, 404, { ok: false, error: 'Not found.' });
  });

  return server;
}

if (require.main === module) {
  const server = createDevtoolsSnapshotServer();
  server.listen(PORT, HOST, () => {
    console.info('[HeavenzFire] DevTools snapshot bridge listening at http://' + HOST + ':' + PORT);
    console.info('[HeavenzFire] Storage is local-only: ' + SNAPSHOT_PATH);
  });
  server.on('error', error => {
    console.error('[HeavenzFire] DevTools snapshot bridge failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { createDevtoolsSnapshotServer, HOST, PORT, EXTENSION_ORIGIN };