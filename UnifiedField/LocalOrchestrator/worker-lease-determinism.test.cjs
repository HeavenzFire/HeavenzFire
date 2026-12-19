'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLogicalClock } = require('./deterministic-runtime.cjs');
const { createWorkerLeaseRegistry } = require('./worker-lease-registry.cjs');
const { createResourceAdmission } = require('./resource-admission.cjs');

function replayOnce() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-w2-replay-'));
  const log = path.join(dir, 'events.jsonl');
  const clock = createLogicalClock(1800000000000);
  let tokenIndex = 0;
  const registry = createWorkerLeaseRegistry({
    eventLogPath: log,
    clock,
    leaseMs: 1000,
    workerStaleMs: 5000,
    admission: createResourceAdmission({ readMetrics: () => ({ sampledAtMs: clock.now(), cpuLoadRatio: 0.1, memoryUsedPercent: 10 }) }),
    randomToken: () => 'test-only-lease-capability-' + String(++tokenIndex).padStart(8, '0')
  });
  registry.registerWorker({ workerId: 'worker-a', role: 'executor', capabilities: ['hash'] });
  registry.enqueueTask({ taskId: 'task-a', goal: 'replay fixture', requiredCapabilities: ['hash'], maxAttempts: 3 });
  const first = registry.claimTask({ workerId: 'worker-a' });
  assert.ok(first.task);
  clock.advance(1000);
  registry.snapshot(); // deterministically records expiry at expiresAt <= logical now
  const second = registry.claimTask({ workerId: 'worker-a' });
  assert.ok(second.task);
  registry.completeTask({
    workerId: 'worker-a', taskId: 'task-a', leaseToken: second.leaseToken,
    outputSha256: 'a'.repeat(64), evidenceRef: 'fixture://deterministic-replay'
  });
  const bytes = fs.readFileSync(log);
  const events = bytes.toString('utf8').trim().split('\n').map(line => JSON.parse(line));
  fs.rmSync(dir, { recursive: true, force: true });
  return { bytes, events };
}

test('durable registry emits byte-identical event logs with injected logical clock and test token fixture', () => {
  const a = replayOnce(), b = replayOnce();
  assert.deepEqual(a.bytes, b.bytes);
  assert.deepEqual(a.events.map(e => e.eventId), b.events.map(e => e.eventId));
  assert.ok(a.events.some(e => e.type === 'lease_expired'));
  assert.equal(a.events.at(-1).type, 'task_completed');
});

test('production default lease capability generator remains cryptographically random', () => {
  const source = fs.readFileSync(path.join(__dirname, 'worker-lease-registry.cjs'), 'utf8');
  assert.match(source, /randomToken = \(\) => crypto\.randomBytes\(32\)\.toString\('base64url'\)/);
});
