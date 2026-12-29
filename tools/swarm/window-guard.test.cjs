'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createWindowGuard, EXIT } = require('./window-guard.cjs');

const acquire = (id, n, nowMs = n, ttlMs = 10) =>
  ({ action: 'ACQUIRE', windowId: id, ownerId: 'owner-A', commandId: 'acq-' + n, nowMs, ttlMs });
const release = (id, n, fence, nowMs) =>
  ({ action: 'RELEASE', windowId: id, ownerId: 'owner-A', commandId: 'rel-' + n, nowMs, fence });
const renew = (id, n, fence, nowMs, ttlMs = 10) =>
  ({ action: 'RENEW', windowId: id, ownerId: 'owner-A', commandId: 'ren-' + n, nowMs, ttlMs, fence });

test('acquire, renew, check and release preserve the fencing token', () => {
  const result = createWindowGuard({ capacity: 2, commands: [
    acquire('w1', 1, 1, 10),
    renew('w1', 1, 1, 5, 20),
    { action: 'CHECK', windowId: 'w1', ownerId: 'owner-A', commandId: 'check-1', nowMs: 6 },
    release('w1', 1, 1, 7)
  ] });
  assert.equal(result.verdict, 'GO');
  assert.deepEqual(result.results.map(row => row.decision), ['GO', 'GO', 'GO', 'GO']);
  assert.equal(result.windows[0].status, 'RELEASED');
  assert.equal(result.windows[0].expiresAtMs, 25);
});

test('expiry boundary is inclusive and expired capacity is immediately reusable', () => {
  const result = createWindowGuard({ capacity: 1, commands: [
    acquire('w1', 1, 0, 5),
    acquire('w2', 2, 5, 5)
  ] });
  assert.equal(result.verdict, 'GO');
  assert.equal(result.windows[0].status, 'EXPIRED');
  assert.equal(result.windows[1].status, 'ACTIVE');
  assert.equal(result.windows[1].fence, 2);
});

test('capacity holds until a slot expires or is released', () => {
  const result = createWindowGuard({ capacity: 1, commands: [
    acquire('w1', 1, 0, 100),
    acquire('w2', 2, 1, 100),
    release('w1', 1, 1, 2),
    acquire('w2', 3, 3, 100)
  ] });
  assert.equal(result.verdict, 'HOLD');
  assert.equal(result.exitCode, EXIT.HOLD);
  assert.deepEqual(result.results.map(row => row.decision), ['GO', 'HOLD', 'GO', 'GO']);
});

test('stale fencing token cannot renew or release a reacquired window', () => {
  const result = createWindowGuard({ capacity: 1, commands: [
    acquire('w1', 1, 0, 5),
    acquire('w1', 2, 5, 10),
    renew('w1', 3, 1, 6),
    release('w1', 4, 1, 7),
    { action: 'CHECK', windowId: 'w1', ownerId: 'owner-A', commandId: 'check-2', nowMs: 8 }
  ] });
  assert.equal(result.verdict, 'HOLD');
  assert.equal(result.windows[0].fence, 2);
  assert.equal(result.windows[0].status, 'ACTIVE');
  assert.deepEqual(result.results.map(row => row.decision), ['GO', 'GO', 'HOLD', 'HOLD', 'GO']);
});

test('replay is idempotent; conflicting command reuse and time regression fail closed', () => {
  const first = acquire('w1', 1, 1, 10);
  const result = createWindowGuard({ commands: [
    first, first,
    { ...first, ownerId: 'owner-B' },
    acquire('w2', 2, 0, 10)
  ] });
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.exitCode, EXIT.FAIL);
  assert.deepEqual(result.results.map(row => row.decision), ['GO', 'IDEMPOTENT', 'FAIL', 'FAIL']);
});

test('invalid capacity and malformed commands fail closed', () => {
  assert.equal(createWindowGuard({ capacity: 0, commands: [] }).exitCode, EXIT.FAIL);
  assert.equal(createWindowGuard({ commands: [{ action: 'BOGUS' }] }).exitCode, EXIT.FAIL);
});

test('10,000 windows complete on pure API with deterministic capacity and fencing', () => {
  const commands = [];
  for (let i = 0; i < 10000; i++) {
    commands.push(acquire('w' + i, i, i * 2, 1));
    commands.push(acquire('w' + i, 10000 + i, i * 2 + 1, 1));
  }
  const a = createWindowGuard({ capacity: 1, commands });
  const b = createWindowGuard({ capacity: 1, commands });
  assert.deepEqual(a, b);
  assert.equal(a.verdict, 'GO');
  assert.equal(a.counts.acquired, 10000);
  assert.equal(a.counts.expired, 9999);
  assert.equal(a.counts.active, 1);
  assert.equal(a.windows[9999].fence, 10000);
  assert.equal(a.dispatchPerformed, false);
});

test('CLI runs 10,000-command GO and HOLD paths and returns exact exit codes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-window-guard-'));
  try {
    const script = path.join(__dirname, 'window-guard.cjs');
    const input = path.join(dir, 'request.json');
    const commands = [];
    for (let i = 0; i < 10000; i++) commands.push(acquire('w' + i, i, i, 100000));
    fs.writeFileSync(input, JSON.stringify({ capacity: 10000, commands }));
    const go = spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    assert.equal(go.status, EXIT.GO);
    assert.equal(JSON.parse(go.stdout).counts.active, 10000);

    const holdCommands = commands.slice(0, 9999).concat([acquire('overflow', 10000, 10000, 100000)]);
    fs.writeFileSync(input, JSON.stringify({ capacity: 9999, commands: holdCommands }));
    const hold = spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    assert.equal(hold.status, EXIT.HOLD);
    assert.equal(JSON.parse(hold.stdout).counts.held, 1);
    assert.equal(spawnSync(process.execPath, [script], { encoding: 'utf8' }).status, EXIT.USAGE);
    assert.equal(spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' }).status, EXIT.GO);
    fs.writeFileSync(input, '{');
    assert.equal(spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8' }).status, EXIT.OPERATIONAL);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
