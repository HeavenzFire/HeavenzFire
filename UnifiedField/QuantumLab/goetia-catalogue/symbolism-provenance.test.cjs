'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const registry = require('./registry.json');
const profiles = require('./profiles.json');
const index = require('./symbolism-provenance.json');

test('symbolism/provenance index covers the 72-entry Goetia registry exactly once', () => {
  assert.equal(index.count, 72);
  assert.equal(index.records.length, 72);
  assert.deepEqual(index.records.map(x => x.number), registry.records.map(x => x.number));
  assert.deepEqual(index.records.map(x => x.id), registry.records.map(x => x.id));
  assert.equal(new Set(index.records.map(x => x.id)).size, 72);
});

test('literary motif records remain aligned to the source-indexed profile atlas', () => {
  for (const record of index.records) {
    const profile = profiles.records.find(x => x.id === record.id);
    assert.ok(profile, record.id);
    assert.equal(record.name, profile.name);
    assert.deepEqual(record.ranks, profile.ranks);
    assert.deepEqual(record.source.lines, profile.sourceLines);
    assert.deepEqual(record.literarySymbolism.motifs, profile.literaryMotifs);
    assert.equal(record.source.url, profiles.sourceEdition.url);
    assert.ok(record.literarySymbolism.interpretation.length > 20);
  }
});

test('unverified manuscript variants are explicitly unknown, not fabricated', () => {
  for (const record of index.records) {
    assert.equal(record.nameVariants.status, 'not-yet-collated');
    assert.deepEqual(record.nameVariants.readings, []);
    assert.match(record.nameVariants.note, /named witness and folio\/page/);
  }
});

test('emblem provenance and rights gates fail closed', () => {
  for (const record of index.records) {
    assert.equal(record.emblem.status, 'not-reproduced');
    assert.equal(record.emblem.sourceWitness, null);
    assert.equal(record.emblem.folioOrPage, null);
    assert.equal(record.emblem.rightsStatus, 'not-assessed');
    assert.equal(record.emblem.assetPath, null);
  }
  assert.match(index.evidencePolicy.emblemRights, /rights assessment/);
});

test('the three adjacent traditions remain explicitly distinct', () => {
  assert.match(index.distinctions.arsGoetia, /72 numbered entries/);
  assert.match(index.distinctions.shemHaMephorash, /distinct 72-name tradition/);
  assert.match(index.distinctions.enochicWatchers, /separate Enochic Watcher/);
});
