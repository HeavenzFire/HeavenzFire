'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const registry = require('./registry.json');

test('catalogue contains exactly 72 numbered entries', () => {
  assert.equal(registry.count, 72);
  assert.equal(registry.records.length, 72);
  assert.deepEqual(registry.records.map(x => x.number), Array.from({length:72}, (_,i)=>i+1));
});

test('record identifiers and names are unique', () => {
  assert.equal(new Set(registry.records.map(x=>x.id)).size, 72);
  assert.equal(new Set(registry.records.map(x=>x.name)).size, 72);
});

test('every record has provenance and a recognized rank', () => {
  const allowed = new Set(['King','Duke','Prince','Marquis','President','Earl','Knight']);
  for (const item of registry.records) {
    assert.match(item.id, /^[a-z0-9-]+$/);
    assert.ok(item.name.length > 0);
    assert.ok(item.ranks.length > 0, item.name);
    assert.ok(item.ranks.every(rank => allowed.has(rank)), item.name);
    assert.equal(item.tradition, 'Ars Goetia / Lemegeton');
    assert.ok(item.sourceUrl.startsWith('https://'));
    assert.ok(item.evidenceStatus.length > 0);
  }
});

test('project seven are included but edition King class remains complete', () => {
  const kings = registry.records.filter(x=>x.ranks.includes('King')).map(x=>x.name);
  for (const name of ['Bael','Paimon','Beleth','Purson','Asmoday','Vine','Balam','Zagan','Belial']) {
    assert.ok(kings.includes(name), name);
  }
  assert.equal(kings.length, 9);
});

test('tradition boundaries are explicit', () => {
  assert.match(registry.distinction, /separate from the 72 Shem HaMephorash/);
  assert.match(registry.distinction, /Enochic Watcher registry/);
});
