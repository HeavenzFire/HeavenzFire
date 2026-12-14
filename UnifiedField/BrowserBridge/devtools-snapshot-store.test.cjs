'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDevtoolsSnapshotStore, sanitizeDevtoolsSnapshot } = require('./devtools-snapshot-store.cjs');

test('stores a bounded local snapshot and verifies its SHA-256 integrity', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-devtools-store-'));
  const file = path.join(directory, 'latest.json');
  try {
    const store = createDevtoolsSnapshotStore(file);
    const result = store.save({
      schema: 'heavenzfire.devtools-snapshot.v1',
      capturedAt: '2026-12-14T12:00:00.000Z',
      page: { url: 'https://example.com/app?session=secret', title: 'Fixture', readyState: 'complete' },
      resources: [{ url: 'https://example.com/app.js?token=secret', type: 'script' }],
      requests: [{ method: 'GET', status: 200, url: 'https://example.com/api?key=secret', type: 'application/json', durationMs: 12 }],
      serviceWorkers: { supported: true, registrations: [] },
      workspace: { status: 'not-inspected', note: 'Native DevTools workspace state is not exposed.' }
    });
    const record = store.read();
    assert.equal(result.digest, record.integrity.digest);
    assert.equal(record.page.url, 'https://example.com/app?[query redacted]');
    assert.equal(record.resources[0].url, 'https://example.com/app.js?[query redacted]');
    assert.equal(record.requests[0].url, 'https://example.com/api?[query redacted]');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('includes source text only when the caller explicitly supplies it', () => {
  const base = { schema: 'heavenzfire.devtools-snapshot.v1', page: {}, resources: [], requests: [] };
  assert.equal(sanitizeDevtoolsSnapshot(base).source, null);
  const included = sanitizeDevtoolsSnapshot({
    ...base, source: { url: 'https://example.com/app.js', type: 'script', content: 'const x = 1;' }
  });
  assert.equal(included.source.content, 'const x = 1;');
});

test('rejects wrong schema and bounds explicitly shared source content', () => {
  assert.throws(() => sanitizeDevtoolsSnapshot({ schema: 'wrong' }), /schema/);
  const huge = 'x'.repeat(600000);
  const snapshot = sanitizeDevtoolsSnapshot({
    schema: 'heavenzfire.devtools-snapshot.v1',
    source: { url: 'https://example.com/app.js', content: huge }
  });
  assert.equal(snapshot.source.content.length, 500000);
  assert.equal(snapshot.source.truncated, true);
});

test('stores selected Workspace and Overrides files with relative paths and bounded content', () => {
  const snapshot = sanitizeDevtoolsSnapshot({
    schema: 'heavenzfire.devtools-snapshot.v1',
    workspace: {
      status: 'folder-selected',
      folder: {
        name: 'UnifiedField',
        fileCount: 3,
        totalBytes: 25,
        files: [
          { path: 'src/main.js', size: 12, content: 'const main=1;' },
          { path: '../outside.txt', size: 6, content: 'outside' },
          { path: 'C:\\\\private.txt', size: 7, content: 'private' }
        ]
      }
    },
    overrides: {
      status: 'folder-selected',
      folder: {
        name: 'Overrides',
        files: [{ path: 'app.js', size: 8, content: 'override' }]
      }
    }
  });
  assert.equal(snapshot.workspace.folder.files.length, 1);
  assert.equal(snapshot.workspace.folder.files[0].path, 'src/main.js');
  assert.equal(snapshot.overrides.folder.files[0].content, 'override');
});

test('detects tampering after a snapshot is stored', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-devtools-tamper-'));
  const file = path.join(directory, 'latest.json');
  try {
    const store = createDevtoolsSnapshotStore(file);
    store.save({ schema: 'heavenzfire.devtools-snapshot.v1', page: { title: 'Original' } });
    const record = JSON.parse(fs.readFileSync(file, 'utf8'));
    record.page.title = 'Tampered';
    fs.writeFileSync(file, JSON.stringify(record));
    assert.throws(() => store.read(), /integrity check failed/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});