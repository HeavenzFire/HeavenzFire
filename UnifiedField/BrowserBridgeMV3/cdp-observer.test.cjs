'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { schemaOnly, frameOrigins, originOf, assertLoopbackHttp, serializeRecords } = require('./cdp-observer.cjs');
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
