'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createLeaseEnvelopeLedger, EXIT, canonical, sha256 } = require('./lease-envelope-ledger.cjs');

const cmd = (action, nowMs, extra = {}) => ({ action, taskId: 'task-A', leaseId: 'lease-A', ownerId: 'worker-A', nowMs, ...extra });

test('acquire, renew, release produces deterministic hash-chained events', () => {
  const commands = [cmd('ACQUIRE', 1000, { ttlMs: 5000 }), cmd('RENEW', 2000, { fencingToken: 1, ttlMs: 6000 }), cmd('RELEASE', 3000, { fencingToken: 1 })];
  const a = createLeaseEnvelopeLedger({ commands }), b = createLeaseEnvelopeLedger({ commands });
  assert.deepEqual(a, b);
  assert.equal(a.verdict, 'GO');
  assert.deepEqual(a.results.map(x => x.decision), ['GO', 'GO', 'GO']);
  assert.equal(a.leases[0].status, 'RELEASED');
  assert.equal(a.events.every((e, i) => e.sequence === i + 1 && e.previousHash === (i ? a.events[i - 1].eventHash : '0'.repeat(64))), true);
  for (const event of a.events) { const { eventHash, ...payload } = event; assert.equal(eventHash, sha256(payload)); }
});

test('expiry permits a new owner and increments fencing generation', () => {
  const result = createLeaseEnvelopeLedger({ commands: [
    cmd('ACQUIRE', 1000, { ttlMs: 1000 }),
    { action: 'ACQUIRE', taskId: 'task-A', leaseId: 'lease-B', ownerId: 'worker-B', nowMs: 2000, ttlMs: 1000 }
  ] });
  assert.equal(result.verdict, 'GO');
  assert.equal(result.events[1].type, 'LEASE_EXPIRED');
  assert.equal(result.leases[0].ownerId, 'worker-B');
  assert.equal(result.leases[0].fencingToken, 2);
  assert.equal(result.generations['task-A'], 2);
});

test('active contention and stale fencing tokens are held without mutating lease', () => {
  const result = createLeaseEnvelopeLedger({ commands: [
    cmd('ACQUIRE', 1000),
    { action: 'ACQUIRE', taskId: 'task-A', leaseId: 'lease-B', ownerId: 'worker-B', nowMs: 1100 },
    { action: 'RELEASE', taskId: 'task-A', leaseId: 'lease-A', ownerId: 'worker-A', nowMs: 1200, fencingToken: 0 }
  ] });
  assert.equal(result.verdict, 'HOLD');
  assert.deepEqual(result.results.map(x => x.decision), ['GO', 'HOLD', 'HOLD']);
  assert.equal(result.leases[0].status, 'ACTIVE');
  assert.equal(result.events.length, 1);
});

test('expired owner cannot renew or release after replacement lease fences it', () => {
  const result = createLeaseEnvelopeLedger({ commands: [
    cmd('ACQUIRE', 1000, { ttlMs: 1000 }),
    { action: 'ACQUIRE', taskId: 'task-A', leaseId: 'lease-B', ownerId: 'worker-B', nowMs: 2000 },
    cmd('RELEASE', 2100, { fencingToken: 1 })
  ] });
  assert.equal(result.verdict, 'HOLD');
  assert.equal(result.leases[0].ownerId, 'worker-B');
  assert.equal(result.leases[0].fencingToken, 2);
});

test('same lease acquisition is idempotent and does not mint another fence', () => {
  const result = createLeaseEnvelopeLedger({ commands: [cmd('ACQUIRE', 1000), cmd('ACQUIRE', 1100)] });
  assert.equal(result.verdict, 'GO');
  assert.deepEqual(result.results.map(x => x.decision), ['GO', 'IDEMPOTENT']);
  assert.equal(result.generations['task-A'], 1);
  assert.equal(result.events.length, 1);
});

test('invalid identifiers, time, and TTL fail closed with exit 2', () => {
  const result = createLeaseEnvelopeLedger({ commands: [cmd('ACQUIRE', -1), cmd('ACQUIRE', 1000, { ttlMs: 999 })] });
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.exitCode, EXIT.FAIL);
  assert.equal(result.errors.length, 2);
});

test('command clock regression fails closed instead of rewriting lease history', () => {
  const result = createLeaseEnvelopeLedger({ commands: [cmd('ACQUIRE', 2000), cmd('RENEW', 1000, { fencingToken: 1 })] });
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.errors.includes('command_1_time_regressed'), true);
  assert.equal(result.leases[0].expiresAtMs, 32000);
});

test('10,000 task leases produce exact monotonic fencing and integrity', () => {
  const commands = Array.from({ length: 10000 }, (_, i) => ({ action: 'ACQUIRE', taskId: 'task-' + String(i).padStart(5, '0'), leaseId: 'lease-' + i, ownerId: 'worker-' + i, nowMs: 1000, ttlMs: 30000 }));
  const result = createLeaseEnvelopeLedger({ commands });
  assert.equal(result.verdict, 'GO');
  assert.equal(result.counts.commands, 10000);
  assert.equal(result.counts.events, 10000);
  assert.equal(result.counts.active, 10000);
  assert.equal(result.leases.length, 10000);
  assert.equal(result.events[9999].sequence, 10000);
  const { integrity, ...payload } = result;
  assert.equal(integrity.sha256, sha256(canonical(payload)));
});

test('CLI executes 10,000-command GO and contention HOLD with honest exit codes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-lease-cli-'));
  try {
    const script = path.join(__dirname, 'lease-envelope-ledger.cjs'), input = path.join(dir, 'request.json');
    const commands = Array.from({ length: 10000 }, (_, i) => ({ action: 'ACQUIRE', taskId: 'task-' + i, leaseId: 'lease-' + i, ownerId: 'worker-' + i, nowMs: 1000 }));
    fs.writeFileSync(input, JSON.stringify({ commands }));
    const go = spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    assert.equal(go.status, EXIT.GO);
    assert.equal(JSON.parse(go.stdout).counts.active, 10000);
    const holdCommands = commands.slice(0, 9999);
    holdCommands.push({ action: 'ACQUIRE', taskId: 'task-0', leaseId: 'other', ownerId: 'other', nowMs: 1001 });
    fs.writeFileSync(input, JSON.stringify({ commands: holdCommands }));
    const hold = spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    assert.equal(hold.status, EXIT.HOLD);
    assert.equal(JSON.parse(hold.stdout).verdict, 'HOLD');
    fs.writeFileSync(input, JSON.stringify({ commands: 'invalid' }));
    assert.equal(spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8' }).status, EXIT.FAIL);
    fs.writeFileSync(input, '{');
    assert.equal(spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8' }).status, EXIT.OPERATIONAL);
    assert.equal(spawnSync(process.execPath, [script], { encoding: 'utf8' }).status, EXIT.USAGE);
    assert.equal(spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' }).status, EXIT.GO);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
