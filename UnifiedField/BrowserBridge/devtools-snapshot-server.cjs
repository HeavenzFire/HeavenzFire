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
  const workSessions = new Map();
  const workRequests = new Map();
  const WORK_SESSION_TTL_MS = 15000;
  const WORK_REQUEST_TTL_MS = 120000;
  const WORK_MAX_RESULT_BYTES = 65536;
  function localAssistantOrigin(origin) {
    return !origin || origin === 'http://' + host + ':' + port;
  }
  function workEvent(type, details) {
    try {
      fs.mkdirSync(dataRoot, { recursive: true });
      fs.appendFileSync(eventsPath, JSON.stringify({
        schema: 'heavenzfire.devtools-event.v1',
        timestamp: new Date().toISOString(),
        type,
        details
      }) + '\\n', 'utf8');
    } catch {}
  }
  function pruneWorkState() {
    const now = Date.now();
    for (const [id, session] of workSessions) {
      if (!session.active || now - Date.parse(session.lastSeenAt) > WORK_SESSION_TTL_MS) {
        session.active = false;
        for (const request of workRequests.values()) {
          if (request.sessionId === id && ['queued', 'executing'].includes(request.status)) {
            request.status = 'cancelled';
            request.finishedAt = new Date().toISOString();
          }
        }
      }
    }
    for (const [id, request] of workRequests) {
      if (now - Date.parse(request.createdAt) > WORK_REQUEST_TTL_MS) workRequests.delete(id);
    }
  }
  function getActiveWorkSession(id) {
    pruneWorkState();
    const session = workSessions.get(String(id || ''));
    if (!session || !session.active || Date.now() - Date.parse(session.lastSeenAt) > WORK_SESSION_TTL_MS) {
      throw new Error('work_tab_session_inactive_enable_work_in_devtools');
    }
    return session;
  }
  function validateWorkAction(input, session) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('work_action_required');
    const action = String(input.action || '');
    const selector = typeof input.selector === 'string' ? input.selector.trim() : '';
    if (['snapshot'].includes(action)) return { action };
    if (['inspect', 'click', 'fill', 'press'].includes(action)) {
      if (!selector || selector.length > 300) throw new Error('work_selector_must_be_1_to_300_characters');
      if (action === 'fill') {
        if (typeof input.value !== 'string' || input.value.length > 20000) throw new Error('work_fill_value_over_20000_characters');
        return { action, selector, value: input.value };
      }
      if (action === 'press') {
        const allowedKeys = new Set(['Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'Backspace', 'Delete', 'Control+A', 'Meta+A']);
        if (!allowedKeys.has(input.key)) throw new Error('work_key_not_allowlisted');
        return { action, selector, key: input.key };
      }
      return { action, selector };
    }
    if (action === 'replace_resource') {
      if (typeof input.resourceUrl !== 'string' || typeof input.content !== 'string' || input.content.length > 500000) {
        throw new Error('work_resource_url_and_content_required_content_max_500000');
      }
      let resource;
      try { resource = new URL(input.resourceUrl); } catch { throw new Error('work_resource_url_invalid'); }
      if (!['http:', 'https:'].includes(resource.protocol) || resource.origin !== session.origin) {
        throw new Error('work_resource_must_match_active_tab_origin');
      }
      return { action, resourceUrl: input.resourceUrl, content: input.content };
    }
    throw new Error('work_action_not_allowlisted');
  }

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
    if (req.method === 'GET' && pathname === '/health') {
      return reply(res, 200, {
        ok: true,
        service: 'heavenzfire-devtools-snapshot-bridge',
        host,
        port,
        extensionOrigin,
        storage: 'local-only',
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