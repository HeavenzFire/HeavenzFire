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
      }) + '\n', 'utf8');
    } catch {}
  }
  function pruneWorkState() {
    const now = Date.now();
    for (const [id, session] of workSessions) {
      if (!session.active || now - Date.parse(session.lastSeenAt) > WORK_SESSION_TTL_MS) {
        session.active = false;
        for (const request of workRequests.values()) {
          if (request.sessionId === id && ['queued', 'approved', 'executing'].includes(request.status)) {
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

    const requestUrl = new URL(req.url, 'http://' + host + ':' + port);
    const pathname = requestUrl.pathname;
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
    if (req.method === 'POST' && pathname === '/api/work/session') {
      if (origin !== extensionOrigin) return reply(res, 403, { ok: false, error: 'Work session registration requires the pinned extension origin.' });
      let input;
      try { input = await readBody(req, 4096); }
      catch (error) { return reply(res, 400, { ok: false, error: String(error.message || error).slice(0, 160) }); }
      const tabId = Number(input.tabId);
      let pageUrl;
      try { pageUrl = new URL(String(input.url || '')); }
      catch { return reply(res, 400, { ok: false, error: 'A valid inspected page URL is required.' }); }
      if (!Number.isSafeInteger(tabId) || tabId < 0 || !['http:', 'https:'].includes(pageUrl.protocol)) {
        return reply(res, 400, { ok: false, error: 'Work sessions require a valid tab ID and HTTP(S) page.' });
      }
      const id = require('node:crypto').randomBytes(16).toString('hex');
      const session = {
        id, tabId, origin: pageUrl.origin,
        url: pageUrl.origin + pageUrl.pathname,
        title: String(input.title || '').slice(0, 300),
        active: true, createdAt: new Date().toISOString(), lastSeenAt: new Date().toISOString()
      };
      workSessions.set(id, session);
      workEvent('WorkTabSessionEnabled', { sessionId: id, tabId, origin: session.origin });
      return reply(res, 201, { ok: true, session });
    }
    if (req.method === 'POST' && pathname === '/api/work/session/heartbeat') {
      if (origin !== extensionOrigin) return reply(res, 403, { ok: false, error: 'Work heartbeat requires the pinned extension origin.' });
      let input;
      try { input = await readBody(req, 4096); }
      catch (error) { return reply(res, 400, { ok: false, error: String(error.message || error).slice(0, 160) }); }
      const session = workSessions.get(String(input.sessionId || ''));
      if (!session || !session.active || Number(input.tabId) !== session.tabId) {
        return reply(res, 404, { ok: false, error: 'Work tab session is no longer active.' });
      }
      let pageUrl;
      try { pageUrl = new URL(String(input.url || '')); }
      catch { return reply(res, 400, { ok: false, error: 'Invalid inspected page URL.' }); }
      if (pageUrl.origin !== session.origin) {
        session.active = false;
        workEvent('WorkTabOriginChanged', { sessionId: session.id, previousOrigin: session.origin, nextOrigin: pageUrl.origin });
        return reply(res, 409, { ok: false, error: 'Inspected tab changed origin; create a new Work session.' });
      }
      session.url = pageUrl.origin + pageUrl.pathname;
      session.title = String(input.title || '').slice(0, 300);
      session.lastSeenAt = new Date().toISOString();
      return reply(res, 200, { ok: true, sessionId: session.id, lastSeenAt: session.lastSeenAt });
    }
    if (req.method === 'POST' && pathname === '/api/work/session/close') {
      if (origin !== extensionOrigin) return reply(res, 403, { ok: false, error: 'Work session close requires the pinned extension origin.' });
      let input;
      try { input = await readBody(req, 4096); }
      catch (error) { return reply(res, 400, { ok: false, error: String(error.message || error).slice(0, 160) }); }
      const session = workSessions.get(String(input.sessionId || ''));
      if (session) {
        session.active = false;
        for (const request of workRequests.values()) {
          if (request.sessionId === session.id && ['queued', 'executing'].includes(request.status)) {
            request.status = 'cancelled';
            request.finishedAt = new Date().toISOString();
          }
        }
        workEvent('WorkTabSessionDisabled', { sessionId: session.id, tabId: session.tabId });
      }
      return reply(res, 200, { ok: true, closed: !!session });
    }
    if (req.method === 'GET' && pathname === '/api/work/pending') {
      if (origin !== extensionOrigin) return reply(res, 403, { ok: false, error: 'Work approval queue requires the pinned extension origin.' });
      let session;
      try { session = getActiveWorkSession(requestUrl.searchParams.get('sessionId')); }
      catch (error) { return reply(res, 409, { ok: false, error: error.message }); }
      const request = [...workRequests.values()].find(item => item.sessionId === session.id && item.status === 'queued');
      return reply(res, 200, { ok: true, request: request ? {
        id: request.id, action: request.action, status: request.status, createdAt: request.createdAt
      } : null });
    }
    if (req.method === 'POST' && pathname === '/api/work/approve') {
      if (origin !== extensionOrigin) return reply(res, 403, { ok: false, error: 'Work approvals require the pinned extension origin.' });
      let input;
      try { input = await readBody(req, 4096); }
      catch (error) { return reply(res, 400, { ok: false, error: String(error.message || error).slice(0, 160) }); }
      let session;
      try { session = getActiveWorkSession(input.sessionId); }
      catch (error) { return reply(res, 409, { ok: false, error: error.message }); }
      const request = workRequests.get(String(input.requestId || ''));
      if (!request || request.sessionId !== session.id || request.status !== 'queued') {
        return reply(res, 404, { ok: false, error: 'Matching queued Work request not found.' });
      }
      if (input.approved === true) {
        request.status = 'approved';
        request.approvedAt = new Date().toISOString();
        workEvent('WorkTabActionApproved', { requestId: request.id, sessionId: session.id, action: request.action.action });
      } else if (input.approved === false) {
        request.status = 'rejected';
        request.finishedAt = new Date().toISOString();
        workEvent('WorkTabActionRejected', { requestId: request.id, sessionId: session.id, action: request.action.action });
      } else {
        return reply(res, 400, { ok: false, error: 'An explicit approved boolean is required.' });
      }
      return reply(res, 200, { ok: true, status: request.status });
    }
    if (req.method === 'GET' && pathname === '/api/work/next') {
      if (origin !== extensionOrigin) return reply(res, 403, { ok: false, error: 'Work polling requires the pinned extension origin.' });
      let session;
      try { session = getActiveWorkSession(requestUrl.searchParams.get('sessionId')); }
      catch (error) { return reply(res, 409, { ok: false, error: error.message }); }
      const request = [...workRequests.values()].find(item => item.sessionId === session.id && item.status === 'approved');
      if (!request) return reply(res, 200, { ok: true, request: null });
      request.status = 'executing';
      request.startedAt = new Date().toISOString();
      workEvent('WorkTabActionStarted', { requestId: request.id, sessionId: session.id, action: request.action.action });
      return reply(res, 200, { ok: true, request: { id: request.id, action: request.action, createdAt: request.createdAt } });
    }
    if (req.method === 'POST' && pathname === '/api/work/result') {
      if (origin !== extensionOrigin) return reply(res, 403, { ok: false, error: 'Work results require the pinned extension origin.' });
      let input;
      try { input = await readBody(req, WORK_MAX_RESULT_BYTES); }
      catch (error) { return reply(res, 400, { ok: false, error: String(error.message || error).slice(0, 160) }); }
      const request = workRequests.get(String(input.requestId || ''));
      if (!request || request.sessionId !== String(input.sessionId || '') || request.status !== 'executing') {
        return reply(res, 404, { ok: false, error: 'Matching executing Work request not found.' });
      }
      const serialized = JSON.stringify(input.result === undefined ? null : input.result);
      if (Buffer.byteLength(serialized, 'utf8') > WORK_MAX_RESULT_BYTES) {
        return reply(res, 413, { ok: false, error: 'Work result exceeds the 64 KiB limit.' });
      }
      request.status = input.ok === true ? 'completed' : 'failed';
      request.result = input.ok === true ? (input.result === undefined ? null : input.result) : null;
      request.error = input.ok === true ? null : String(input.error || 'Browser action failed.').slice(0, 500);
      request.finishedAt = new Date().toISOString();
      workEvent('WorkTabActionFinished', { requestId: request.id, sessionId: request.sessionId, action: request.action.action, status: request.status });
      return reply(res, 200, { ok: true, status: request.status });
    }
    if (req.method === 'GET' && pathname === '/api/work/sessions') {
      if (!localAssistantOrigin(origin)) return reply(res, 403, { ok: false, error: 'Work session listing is restricted to the local assistant.' });
      pruneWorkState();
      const sessions = [...workSessions.values()].filter(item => item.active).map(item => ({
        id: item.id, tabId: item.tabId, origin: item.origin, url: item.url,
        title: item.title, lastSeenAt: item.lastSeenAt
      }));
      return reply(res, 200, { ok: true, sessions });
    }
    if (req.method === 'POST' && pathname === '/api/work/request') {
      if (!localAssistantOrigin(origin)) return reply(res, 403, { ok: false, error: 'Work requests are restricted to the local assistant.' });
      let input;
      try { input = await readBody(req, WORK_MAX_RESULT_BYTES); }
      catch (error) { return reply(res, 400, { ok: false, error: String(error.message || error).slice(0, 160) }); }
      let session;
      try { session = getActiveWorkSession(input.sessionId); }
      catch (error) { return reply(res, 409, { ok: false, error: error.message }); }
      if ([...workRequests.values()].some(item => item.sessionId === session.id && ['queued', 'executing'].includes(item.status))) {
        return reply(res, 409, { ok: false, error: 'A Work action is already pending for this tab.' });
      }
      let action;
      try { action = validateWorkAction(input, session); }
      catch (error) { return reply(res, 400, { ok: false, error: String(error.message || error).slice(0, 180) }); }
      const id = require('node:crypto').randomBytes(16).toString('hex');
      const request = { id, sessionId: session.id, action, status: 'queued', createdAt: new Date().toISOString(), startedAt: null, finishedAt: null, result: null, error: null };
      workRequests.set(id, request);
      workEvent('WorkTabActionQueued', { requestId: id, sessionId: session.id, action: action.action });
      return reply(res, 202, { ok: true, requestId: id, status: request.status });
    }
    const workRequestMatch = pathname.match(/^\/api\/work\/requests\/([a-f0-9]{32})$/);
    if (req.method === 'GET' && workRequestMatch) {
      if (!localAssistantOrigin(origin)) return reply(res, 403, { ok: false, error: 'Work request status is restricted to the local assistant.' });
      pruneWorkState();
      const request = workRequests.get(workRequestMatch[1]);
      if (!request) return reply(res, 404, { ok: false, error: 'Work request not found or expired.' });
      return reply(res, 200, { ok: true, request: { id: request.id, sessionId: request.sessionId, action: request.action.action, status: request.status, result: request.result, error: request.error, createdAt: request.createdAt, startedAt: request.startedAt, finishedAt: request.finishedAt } });
    }
    const workCancelMatch = pathname.match(/^\/api\/work\/cancel\/([a-f0-9]{32})$/);
    if (req.method === 'POST' && workCancelMatch) {
      if (!localAssistantOrigin(origin)) return reply(res, 403, { ok: false, error: 'Work cancellation is restricted to the local assistant.' });
      const request = workRequests.get(workCancelMatch[1]);
      if (!request) return reply(res, 404, { ok: false, error: 'Work request not found.' });
      if (['queued', 'executing'].includes(request.status)) {
        request.status = 'cancelled';
        request.finishedAt = new Date().toISOString();
        workEvent('WorkTabActionCancelled', { requestId: request.id, sessionId: request.sessionId });
      }
      return reply(res, 200, { ok: true, status: request.status });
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