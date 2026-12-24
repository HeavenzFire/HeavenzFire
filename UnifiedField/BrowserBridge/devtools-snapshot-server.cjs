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