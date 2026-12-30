'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runForkedDotBatch, parsePssBytes, selectObservedMemoryBytes } = require('./forked-dot-pool.cjs');

test('forked pool recovers killed OS workers and signs one terminal receipt per Dot', async () => {
  const dots = Array.from({ length: 1000 }, (_, i) => ({ id: 'test-dot-' + i, value: i }));
  const result = await runForkedDotBatch({ dots, workers: 32, injectKills: 8, leaseMs: 3000, heartbeatMs: 25 });
  assert.equal(result.completed, 1000);
  assert.equal(result.uniqueReceipts, 1000);
  assert.equal(result.verifiedReceipts, 1000);
  assert.equal(result.killCount, 8);
  assert.equal(result.recoveries, 8);
  assert.ok(result.heartbeatCount > 0);
  assert.equal(result.errors, 0);
  assert.equal(result.peakLiveWorkers, 32);
  assert.equal(result.peakActiveWorkers, 32);
  assert.ok(result.distinctPids >= 40);
  assert.equal(result.spawnWaveSize, 16);
  assert.equal(result.spawnWaveIntervalMs, 50);
  assert.equal(result.startupTimeoutMs, 120000);
  assert.equal(result.rssGuardBytes, Math.floor(3.5 * 1024 * 1024 * 1024));
  assert.deepEqual(result.workerExecArgv, ['--max-old-space-size=8', '--max-semi-space-size=1', '--no-opt', '--jitless', '--v8-pool-size=1']);
  assert.ok(result.peakWorkerPssBytes > 0);
  assert.ok(result.startupDurationMs > 0);
  assert.ok(result.startupReadyWorkers >= 32);
  assert.ok(result.spawnWaveCount >= 2);
});

test('forked pool rejects duplicate Dot IDs before starting child processes', async () => {
  await assert.rejects(() => runForkedDotBatch({ dots: [{ id: 'same' }, { id: 'same' }], workers: 2 }), /dot_ids_must_be_unique/);
});

test('forked pool rejects traversal identifiers, structured IPC payloads, and oversized values before spawning', async () => {
  await assert.rejects(() => runForkedDotBatch({ dots: [{ id: '../outside', value: 1 }], workers: 1 }), /safe_strings/);
  await assert.rejects(() => runForkedDotBatch({ dots: [{ id: 'safe-dot', value: { nested: true } }], workers: 1 }), /dot_value_invalid/);
  await assert.rejects(() => runForkedDotBatch({ dots: [{ id: 'safe-dot', value: 'x'.repeat(12001) }], workers: 1 }), /dot_value_invalid/);
  await assert.rejects(() => runForkedDotBatch({ dots: [{ id: 'safe-dot', value: 1, delayMs: 2001 }], workers: 1 }), /dot_delay_invalid/);
});

test('PSS parser reads Linux smaps_rollup values with ordinary whitespace', () => {
  assert.equal(parsePssBytes(['Rss: 4096 kB', 'Pss: 123 kB'].join(String.fromCharCode(10))), 123 * 1024);
  assert.equal(parsePssBytes('Rss: 4096 kB'), 0);
});

test('RSS guard prefers cgroup physical-memory delta over all process RSS estimates', () => {
  assert.equal(selectObservedMemoryBytes({ cgroupMemoryChecked: true, peakCgroupMemoryBytes: 2_000, pssMeasurementAvailable: true, peakPssPlusParentRssBytes: 3_000, peakTotalRssBytes: 4_000 }), 2_000);
});

test('RSS guard uses PSS plus parent RSS rather than double-counted worker RSS when available', () => {
  assert.equal(selectObservedMemoryBytes({ cgroupMemoryChecked: false, pssMeasurementAvailable: true, peakPssPlusParentRssBytes: 2_300, peakTotalRssBytes: 4_000 }), 2_300);
});

test('RSS guard conservatively falls back to summed RSS if PSS cannot be measured', () => {
  assert.equal(selectObservedMemoryBytes({ cgroupMemoryChecked: false, pssMeasurementAvailable: false, peakPssPlusParentRssBytes: 0, peakTotalRssBytes: 4_000 }), 4_000);
});
