'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MAX_MEMORY_BYTES, appendJsonlDurable, readJsonlStrict } = require('./brain-memory-store.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-brain-memory-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, file: path.join(root, 'brain-memory.jsonl') };
}

test('durable JSONL appends round-trip ordered episodic records', t => {
  const { file } = fixture(t);
  assert.deepEqual(readJsonlStrict(file), []);
  appendJsonlDurable(file, { role: 'user', content: 'first', sequence: 1 });
  appendJsonlDurable(file, { role: 'assistant', content: 'second', sequence: 2 });
  assert.deepEqual(readJsonlStrict(file), [
    { role: 'user', content: 'first', sequence: 1 },
    { role: 'assistant', content: 'second', sequence: 2 }
  ]);
});

test('malformed complete records fail closed without discarding source bytes', t => {
  const { file } = fixture(t);
  const raw = '{"role":"user"}\n{broken}\n';
  fs.writeFileSync(file, raw, 'utf8');
  assert.throws(() => readJsonlStrict(file), { code: 'memory_log_invalid_line_2' });
  assert.equal(fs.readFileSync(file, 'utf8'), raw);
});

test('a torn final record fails closed and is preserved for recovery', t => {
  const { file } = fixture(t);
  const raw = '{"role":"user"}\n{"role":"assistant"';
  fs.writeFileSync(file, raw, 'utf8');
  assert.throws(() => readJsonlStrict(file), { code: 'memory_log_torn_tail' });
  assert.equal(fs.readFileSync(file, 'utf8'), raw);
});

test('array and scalar JSONL records are rejected', t => {
  const { file } = fixture(t);
  fs.writeFileSync(file, '[]\n', 'utf8');
  assert.throws(() => readJsonlStrict(file), { code: 'memory_log_record_invalid_1' });
  fs.writeFileSync(file, '42\n', 'utf8');
  assert.throws(() => readJsonlStrict(file), { code: 'memory_log_record_invalid_1' });
});

test('append refuses to cross the bounded memory journal size limit', t => {
  const { file } = fixture(t);
  fs.writeFileSync(file, ' '.repeat(MAX_MEMORY_BYTES), 'utf8');
  assert.throws(() => appendJsonlDurable(file, { role: 'user', content: 'overflow' }), { code: 'memory_size_limit_exceeded' });
  assert.equal(fs.statSync(file).size, MAX_MEMORY_BYTES);
});

test('symbolic-link memory paths are refused', t => {
  const { root, file } = fixture(t);
  const target = path.join(root, 'real.jsonl');
  fs.writeFileSync(target, '{"role":"user"}\n', 'utf8');
  try { fs.symlinkSync(target, file); }
  catch (error) { if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) return t.skip('symlink creation unavailable'); throw error; }
  assert.throws(() => readJsonlStrict(file), { code: 'memory_path_not_regular_file' });
  assert.throws(() => appendJsonlDurable(file, { role: 'user' }), { code: 'memory_path_not_regular_file' });
});
