'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SCHEMA = 'heavenzfire.devtools-snapshot.v1';
const MAX_BYTES = 1500000;

function text(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}
function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.origin + url.pathname + (url.search ? '?[query redacted]' : '');
  } catch {
    return '';
  }
}
function worker(value) {
  if (!value || typeof value !== 'object') return null;
  return {
    scriptURL: safeUrl(value.scriptURL),
    state: text(value.state, 40)
  };
}
function safeRelativePath(value) {
  const candidate = text(value, 300).replace(/\\/g, '/');
  if (!candidate || candidate.startsWith('/') || /^[a-z]:/i.test(candidate) ||
      candidate.split('/').some(part => part === '..')) return '';
  return candidate;
}
function folder(value) {
  if (!value || typeof value !== 'object') return null;
  const files = Array.isArray(value.files) ? value.files.slice(0, 30).map(file => {
    const content = typeof file.content === 'string' ? file.content : '';
    return {
      path: safeRelativePath(file.path),
      size: Math.max(0, Math.min(100000, Number(file.size) || Buffer.byteLength(content, 'utf8'))),
      content: content.slice(0, 100000),
      truncated: content.length > 100000
    };
  }).filter(file => file.path) : [];
  return {
    name: text(value.name, 120),
    fileCount: Math.min(30, Math.max(files.length, Number(value.fileCount) || 0)),
    totalBytes: Math.min(300000, Math.max(0, Number(value.totalBytes) || files.reduce((sum, file) => sum + file.size, 0))),
    truncated: value.truncated === true || (Array.isArray(value.files) && value.files.length > 30),
    files
  };
}
function sanitize(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || input.schema !== SCHEMA) {
    throw new TypeError('Invalid snapshot schema: heavenzfire.devtools-snapshot.v1 is required.');
  }
  const page = input.page && typeof input.page === 'object' ? input.page : {};
  const dom = input.dom && typeof input.dom === 'object' ? input.dom : null;
  const workers = input.serviceWorkers && typeof input.serviceWorkers === 'object' ? input.serviceWorkers : null;
  const source = input.source && typeof input.source === 'object' ? input.source : null;
  const attributes = {};
  if (dom && dom.attributes && typeof dom.attributes === 'object') {
    for (const [key, value] of Object.entries(dom.attributes).slice(0, 24)) {
      attributes[text(key, 80)] = text(value, 240);
    }
  }
  const registrations = workers && Array.isArray(workers.registrations)
    ? workers.registrations.slice(0, 50).map(item => ({
        scope: safeUrl(item.scope),
        updateViaCache: text(item.updateViaCache, 40),
        installing: worker(item.installing),
        waiting: worker(item.waiting),
        active: worker(item.active)
      }))
    : [];
  const snapshot = {
    schema: SCHEMA,
    capturedAt: text(input.capturedAt, 40) || new Date().toISOString(),
    page: {
      url: safeUrl(page.url),
      title: text(page.title, 300),
      readyState: text(page.readyState, 30)
    },
    dom: dom ? {
      selector: text(dom.selector, 300),
      found: dom.found === true,
      tag: text(dom.tag, 40),
      id: text(dom.id, 160),
      classes: Array.isArray(dom.classes) ? dom.classes.slice(0, 40).map(v => text(v, 100)) : [],
      text: text(dom.text, 2000),
      attributes,
      rect: dom.rect && typeof dom.rect === 'object' ? {
        x: Number(dom.rect.x) || 0,
        y: Number(dom.rect.y) || 0,
        width: Number(dom.rect.width) || 0,
        height: Number(dom.rect.height) || 0
      } : null,
      children: Array.isArray(dom.children) ? dom.children.slice(0, 80).map(child => ({
        tag: text(child.tag, 40), id: text(child.id, 120),
        classes: Array.isArray(child.classes) ? child.classes.slice(0, 12).map(v => text(v, 80)) : []
      })) : []
    } : null,
    resources: Array.isArray(input.resources) ? input.resources.slice(0, 100).map(item => ({
      url: safeUrl(item.url), type: text(item.type, 100)
    })) : [],
    requests: Array.isArray(input.requests) ? input.requests.slice(-150).map(item => ({
      method: text(item.method, 12).toUpperCase(),
      status: Number.isFinite(Number(item.status)) ? Number(item.status) : 0,
      url: safeUrl(item.url),
      type: text(item.type, 120),
      durationMs: Math.max(0, Math.min(600000, Number(item.durationMs) || 0))
    })) : [],
    serviceWorkers: workers ? {
      supported: workers.supported === true,
      controller: worker(workers.controller),
      registrations
    } : null,
    workspace: {
      status: text(input.workspace && input.workspace.status, 100) || 'not-inspected',
      note: text(input.workspace && input.workspace.note, 500),
      folder: folder(input.workspace && input.workspace.folder)
    },
    overrides: {
      status: text(input.overrides && input.overrides.status, 100) || 'not-inspected',
      note: text(input.overrides && input.overrides.note, 500),
      folder: folder(input.overrides && input.overrides.folder)
    },
    source: source && typeof source.content === 'string' ? {
      url: safeUrl(source.url),
      type: text(source.type, 100),
      content: source.content.slice(0, 500000),
      truncated: source.content.length > 500000
    } : null
  };
  const bytes = Buffer.byteLength(JSON.stringify(snapshot), 'utf8');
  if (bytes > MAX_BYTES) throw new RangeError('Snapshot exceeds the 1.5 MB storage limit.');
  return snapshot;
}

function createDevtoolsSnapshotStore(filePath) {
  if (typeof filePath !== 'string' || !filePath) throw new TypeError('Snapshot file path is required.');
  function save(input) {
    const snapshot = sanitize(input);
    const canonical = JSON.stringify(snapshot);
    const digest = crypto.createHash('sha256').update(canonical).digest('hex');
    const record = {
      ...snapshot,
      receivedAt: new Date().toISOString(),
      integrity: { algorithm: 'sha256', digest }
    };
    const directory = path.dirname(filePath);
    fs.mkdirSync(directory, { recursive: true });
    const temporary = filePath + '.tmp-' + process.pid + '-' + crypto.randomBytes(4).toString('hex');
    fs.writeFileSync(temporary, JSON.stringify(record, null, 2), { encoding: 'utf8', flag: 'wx' });
    fs.renameSync(temporary, filePath);
    return { digest, bytes: Buffer.byteLength(JSON.stringify(record), 'utf8'), receivedAt: record.receivedAt };
  }
  function read() {
    if (!fs.existsSync(filePath)) return null;
    const record = JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
    const integrity = record.integrity;
    if (!integrity || integrity.algorithm !== 'sha256' || typeof integrity.digest !== 'string') {
      throw new Error('DevTools snapshot integrity metadata is missing.');
    }
    const snapshot = { ...record };
    delete snapshot.receivedAt;
    delete snapshot.integrity;
    const actual = crypto.createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
    if (actual !== integrity.digest) throw new Error('DevTools snapshot integrity check failed.');
    return record;
  }
  return { save, read, sanitize };
}

module.exports = { createDevtoolsSnapshotStore, sanitizeDevtoolsSnapshot: sanitize, DEVTOOLS_SNAPSHOT_SCHEMA: SCHEMA, DEVTOOLS_SNAPSHOT_MAX_BYTES: MAX_BYTES };