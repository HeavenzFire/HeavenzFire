'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { collectSnapshot, schemaOnly, frameOrigins, originOf, assertLoopbackHttp, serializeRecords, boundRecord, MAX_RECORD_BYTES, MAX_BATCH_BYTES } = require('./cdp-observer.cjs');
test('CDP endpoint and origins are constrained to loopback and HTTP(S)', () => {
  assert.equal(assertLoopbackHttp('http://127.0.0.1:9222/json/version').port, '9222');
  assert.throws(() => assertLoopbackHttp('https://127.0.0.1:9222/json/version'));
  assert.throws(() => assertLoopbackHttp('http://example.com:9222/json/version'));
  assert.equal(originOf('https://example.test/path?q=secret#fragment'), 'https://example.test');
  assert.equal(originOf('file:///private/data'), null);
});
test('IndexedDB schema projection excludes all record values', () => {
  const schema = schemaOnly({ name: 'app-db', version: 3, objectStores: [{ name: 'messages',
    keyPath: { type: 'string', string: 'id' }, autoIncrement: false,
    indexes: [{ name: 'by-date', keyPath: { type: 'string', string: 'createdAt' }, unique: false, multiEntry: false }],
    records: [{ key: 'secret', value: { message: 'must never appear' } }] }] });
  const encoded = JSON.stringify(schema);
  assert.match(encoded, /messages/); assert.doesNotMatch(encoded, /secret|must never appear|records/);
  assert.equal(schema.stores[0].indexes[0].name, 'by-date');
});
test('oversized IndexedDB schemas collapse to a bounded observation error', () => {
  const stores = Array.from({length: 100}, (_, store) => ({
    name: 'store-' + store,
    keyPath: {type: 'string', value: 'id'},
    autoIncrement: false,
    indexes: Array.from({length: 100}, (_, index) => ({
      name: 'index-' + index + '-' + 'x'.repeat(100),
      keyPath: {type: 'string', value: 'createdAt'},
      unique: false,
      multiEntry: false
    }))
  }));
  const safe = boundRecord({
    schema: 'heavenzfire.browser-evidence.v1',
    observed_at: '2027-01-02T13:00:00.000Z',
    target_id_sha256: 'a'.repeat(64),
    origin: 'https://example.test',
    indexeddb: [{name: 'large', version: 1, stores}]
  });
  assert.equal(safe.observation_error, 'target_snapshot_too_large');
  assert.ok(Buffer.byteLength(JSON.stringify(safe), 'utf8') <= MAX_RECORD_BYTES);
});

test('JSONL serializer rejects batches larger than the importer limit', () => {
  const records = Array.from({length: 40}, () => ({padding: 'x'.repeat(60000)}));
  assert.throws(() => serializeRecords(records), /2 MB ingestion limit/);
  assert.equal(MAX_BATCH_BYTES, 2000000);
});

test('frame traversal returns only normalized origins', () => {
  const origins = [...frameOrigins({ frame: { url: 'https://a.test/path' }, childFrames: [
    { frame: { url: 'https://b.test/secret' }, childFrames: [] },
    { frame: { url: 'chrome-extension://abc/page.html' }, childFrames: [] }
  ] })].sort();
  assert.deepEqual(origins, ['https://a.test', 'https://b.test']);
});
test('JSONL serialization emits real record boundaries', () => {
  const output = serializeRecords([{a: 1}, {b: 2}]);
  const lines = output.trimEnd().split(String.fromCharCode(10));
  assert.equal(lines.length, 2);
  assert.deepEqual(lines.map(line => JSON.parse(line)), [{a: 1}, {b: 2}]);
});

test('snapshot traverses CDP targets and exports only IndexedDB schema metadata', async t => {
  const http = require('node:http');
  const { WebSocketServer } = require('ws');
  let server, wss;
  server = http.createServer((req, res) => {
    res.writeHead(200, {'content-type': 'application/json'});
    res.end(JSON.stringify({webSocketDebuggerUrl: 'ws://127.0.0.1:' + server.address().port + '/devtools/browser/mock'}));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  wss = new WebSocketServer({server, path: '/devtools/browser/mock'});
  const methods = [];
  wss.on('connection', socket => socket.on('message', raw => {
    const message = JSON.parse(raw.toString()); methods.push(message.method);
    const results = {
      'Target.getTargets': {targetInfos: [
        {targetId: 'page-1', type: 'page', url: 'https://example.test/path?private=1'},
        {targetId: 'worker-1', type: 'service_worker', url: 'https://example.test/sw.js'}
      ]},
      'Target.attachToTarget': {sessionId: 'session-1'},
      'Page.getFrameTree': {frameTree: {frame: {url: 'https://example.test/path'}, childFrames: [
        {frame: {url: 'https://cdn.example.test/frame'}, childFrames: []}
      ]}},
      'Storage.getUsageAndQuota': {usage: 100, quota: 1000},
      'IndexedDB.requestDatabaseNames': {databaseNames: ['app-db']},
      'IndexedDB.requestDatabase': {databaseWithObjectStores: {name: 'app-db', version: 2, objectStores: [
        {name: 'items', keyPath: {type: 'string', string: 'id'}, autoIncrement: false, indexes: [
          {name: 'by-created', keyPath: {type: 'string', string: 'createdAt'}, unique: false, multiEntry: false}
        ], records: [{value: 'private-message'}]}
      ]}}
    };
    socket.send(JSON.stringify({id: message.id, result: results[message.method] || {}}));
  }));
  t.after(async () => {
    await new Promise(resolve => wss.close(resolve));
    await new Promise(resolve => server.close(resolve));
  });
  const records = await collectSnapshot({endpoint: 'http://127.0.0.1:' + server.address().port + '/json/version'});
  assert.equal(records.length, 1);
  assert.equal(records[0].origin, 'https://example.test');
  assert.deepEqual(records[0].frame_origins, ['https://cdn.example.test', 'https://example.test']);
  assert.deepEqual(records[0].service_worker_origins, ['https://example.test']);
  assert.equal(records[0].indexeddb[0].stores[0].indexes[0].name, 'by-created');
  assert.doesNotMatch(JSON.stringify(records), /private-message|private=1|records/);
  assert.ok(methods.includes('IndexedDB.requestDatabase'));
  assert.ok(!methods.some(method => ['IndexedDB.requestData', 'DOMStorage.getDOMStorageItems', 'Network.getResponseBody', 'Runtime.evaluate'].includes(method)));
});
