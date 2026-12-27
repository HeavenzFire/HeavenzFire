'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { writeJsonAtomic, readJsonState } = require('./brain-state-store.cjs');

test('atomic state writes replace prior snapshots and round-trip JSON', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-brain-state-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'brain-state.json');
  assert.equal(writeJsonAtomic(file, { revision: 1, workingMemory: ['first'] }), true);
  assert.deepEqual(readJsonState(file), { revision: 1, workingMemory: ['first'] });
  assert.equal(writeJsonAtomic(file, { revision: 2, workingMemory: ['second'] }), true);
  assert.deepEqual(readJsonState(file), { revision: 2, workingMemory: ['second'] });
});

test('atomic state write never leaves temporary files after success', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-brain-state-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'brain-state.json');
  writeJsonAtomic(file, { tick: 7 });
  assert.deepEqual(fs.readdirSync(root), ['brain-state.json']);
});

test('invalid destination preserves the prior snapshot', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-brain-state-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'brain-state.json');
  writeJsonAtomic(file, { revision: 1 });
  assert.throws(() => writeJsonAtomic(path.join(root, 'missing', 'child', '..', '..', 'bad\0path'), { revision: 2 }));
  assert.deepEqual(readJsonState(file), { revision: 1 });
});

test('corrupt or non-object snapshots fail closed', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-brain-state-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'brain-state.json');
  fs.writeFileSync(file, '{broken', 'utf8');
  assert.throws(() => readJsonState(file), SyntaxError);
  fs.writeFileSync(file, '[]', 'utf8');
  assert.throws(() => readJsonState(file), /state_root_must_be_object/);
});
