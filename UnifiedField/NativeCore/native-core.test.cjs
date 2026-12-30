'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const core = require('./index.cjs');
test('canonical JSON sorts nested object keys and hashes deterministically', () => {
  assert.equal(core.canonicalJson({ z: 1, a: { y: 2, x: 3 } }), '{"a":{"x":3,"y":2},"z":1}');
  assert.equal(core.sha256({ a: 1, b: 2 }), core.sha256({ b: 2, a: 1 }));
  assert.throws(() => core.canonicalJson({ x: undefined }));
  const cycle = {}; cycle.self = cycle; assert.throws(() => core.canonicalJson(cycle));
});
test('SHA-256 hashes binary key material as raw bytes', () => {
  const der = Buffer.from([0, 1, 2, 127, 128, 255]);
  const expected = crypto.createHash('sha256').update(der).digest('hex');
  assert.equal(core.sha256(der), expected);
  assert.equal(core.sha256(new Uint8Array(der)), expected);
  assert.notEqual(core.sha256(der), core.sha256(der.toString('hex')));
});
test('ledger chains events and detects tampering', () => {
  const one = core.appendMemory([], { type: 'BOOT', actor: 'core' });
  const two = core.appendMemory(one, { type: 'TASK', task_id: 't-1' });
  assert.equal(core.verifyRecords(two).ok, true);
  const altered = JSON.parse(JSON.stringify(two)); altered[0].event.actor = 'other';
  assert.equal(core.verifyRecords(altered).ok, false);
});
test('file ledger appends and verifies persisted records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-ledger-'));
  const file = path.join(dir, 'events.jsonl');
  try { core.appendFile(file, { type: 'A' }); core.appendFile(file, { type: 'B' }); assert.equal(core.verifyRecords(core.readFile(file)).count, 2); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('capabilities deny by default and detect policy tampering', () => {
  const p = core.createPolicy({ subject: 'worker-1', grants: ['ledger:append'] });
  assert.equal(core.authorize(p, 'ledger:append').allowed, true);
  assert.deepEqual(core.authorize(p, 'process:spawn'), { allowed: false, reason: 'NOT_GRANTED' });
  assert.equal(core.authorize({ ...p, grants: ['process:spawn'] }, 'process:spawn').reason, 'POLICY_TAMPERED');
});
test('expired capability policies fail closed', () => {
  const p = core.createPolicy({ subject: 'worker-2', grants: ['task:run'], expires_utc: '2000-01-01T00:00:00.000Z' });
  assert.equal(core.authorize(p, 'task:run').reason, 'EXPIRED');
});
test('scheduler executes sequentially and continues after task failure', async () => {
  const scheduler = new core.SequentialScheduler(); const order = [];
  const a = scheduler.submit(async () => { order.push('a-start'); await new Promise(r => setTimeout(r, 8)); order.push('a-end'); return 1; });
  const b = scheduler.submit(async () => { order.push('b'); throw new Error('expected'); });
  const c = scheduler.submit(async () => { order.push('c'); return 3; });
  const results = await Promise.all([a, b, c]);
  assert.deepEqual(order, ['a-start', 'a-end', 'b', 'c']);
  assert.deepEqual(results.map(x => x.ok), [true, false, true]);
  assert.equal((await scheduler.drain()).completed, 3);
});
