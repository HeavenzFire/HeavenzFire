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


const profiles = require('./profiles.json');

test('profile atlas contains one source-indexed literary profile per catalogue entry', () => {
  assert.equal(profiles.records.length, 72);
  assert.equal(profiles.records.length, registry.records.length);
  for (let i = 0; i < registry.records.length; i += 1) {
    const source = registry.records[i];
    const profile = profiles.records[i];
    assert.equal(profile.number, source.number);
    assert.equal(profile.id, source.id);
    assert.equal(profile.name, source.name);
    assert.deepEqual(profile.ranks, source.ranks);
    assert.ok(Number.isInteger(profile.sourceLines[0]));
    assert.ok(Number.isInteger(profile.sourceLines[1]));
    assert.ok(profile.sourceLines[0] <= profile.sourceLines[1]);
    assert.ok(profile.appearanceAndTextualRole.length > 20);
    assert.ok(profile.literaryMotifs.length > 0);
    assert.match(profile.evidenceStatus, /secondary summary grounded/);
    assert.match(profile.interpretationBoundary, /No operational ritual/);
  }
});

test('profile atlas explicitly excludes operational and harmful material', () => {
  assert.ok(profiles.excludedContent.includes('invocations and conjurations'));
  assert.ok(profiles.excludedContent.includes('binding, coercion, or dispatch procedures'));
  assert.ok(profiles.excludedContent.includes('instructions for violence, theft, sexual coercion, or harm'));
});
