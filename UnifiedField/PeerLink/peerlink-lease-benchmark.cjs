'use strict';

const os = require('node:os');
const { performance } = require('node:perf_hooks');

function parseList(value, name, min, max) {
  const values = value.split(',').map(Number);
  if (!values.length || values.some(n => !Number.isSafeInteger(n) || n < min || n > max)) {
    throw new RangeError('--' + name + ' must be comma-separated integers from ' + min + ' to ' + max);
  }
  return [...new Set(values)].sort((a, b) => a - b);
}

function parseArgs(argv) {
  const options = { tasks: [1000, 5000, 10000], peers: [8, 32], rounds: 10, burst: 150 };
  for (const arg of argv) {
    const match = arg.match(/^--(tasks|peers|rounds|burst)=(.+)$/);
    if (!match) throw new Error('Unsupported argument: ' + arg);
    if (match[1] === 'tasks') options.tasks = parseList(match[2], 'tasks', 100, 50000);
    else if (match[1] === 'peers') options.peers = parseList(match[2], 'peers', 2, 256);
    else {
      const value = Number(match[2]);
      const max = match[1] === 'rounds' ? 100 : 1000;
      if (!Number.isSafeInteger(value) || value < 1 || value > max) {
        throw new RangeError('--' + match[1] + ' must be an integer from 1 to ' + max);
      }
      options[match[1]] = value;
    }
  }
  return options;
}

function compareExpiry(a, b) {
  return a.lease_until - b.lease_until || a.task_id.localeCompare(b.task_id);
}

function heapPush(heap, entry) {
  heap.push(entry);
  let index = heap.length - 1;
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2);
    if (compareExpiry(heap[parent], entry) <= 0) break;
    heap[index] = heap[parent];
    index = parent;
  }
  heap[index] = entry;
}

function heapPop(heap) {
  if (heap.length === 0) return null;
  const root = heap[0];
  const last = heap.pop();
  if (heap.length > 0) {
    let index = 0;
    while (true) {
      const left = index * 2 + 1;
      const right = left + 1;
      if (left >= heap.length) break;
      let child = left;
      if (right < heap.length && compareExpiry(heap[right], heap[left]) < 0) child = right;
      if (compareExpiry(heap[child], last) >= 0) break;
      heap[index] = heap[child];
      index = child;
    }
    heap[index] = last;
  }
  return root;
}

function buildFixture(taskCount, peerCount, nowMs, leaseMs) {
  const activeCount = Math.floor(taskCount * 0.5);
  const targetPeer = 'peer-' + String(peerCount - 1);
  const tasks = new Map();
  const leasedTasksByPeer = new Map();
  const expiryHeap = [];
  let activeLeaseCount = 0;

  for (let i = 0; i < taskCount; i += 1) {
    const active = i < activeCount;
    const peerIndex = i % peerCount;
    const peerId = 'peer-' + String(peerIndex);
    const prefix = peerIndex === 0 ? 'a-blocker' : peerIndex === peerCount - 1 ? 'z-target' : 'm-peer';
    const taskId = prefix + '-' + String(i).padStart(8, '0');
    const task = {
      task_id: taskId,
      status: active ? 'LEASED' : 'QUEUED',
      peer_id: active ? peerId : null,
      lease_until: active ? nowMs + leaseMs : null,
      fence_token: active ? 1 : 0
    };
    tasks.set(taskId, task);
    if (active) {
      let ids = leasedTasksByPeer.get(peerId);
      if (!ids) leasedTasksByPeer.set(peerId, ids = new Set());
      ids.add(taskId);
      activeLeaseCount += 1;
      heapPush(expiryHeap, {
        task_id: taskId, peer_id: peerId, lease_until: task.lease_until, fence_token: task.fence_token
      });
    }
  }
  return { tasks, leasedTasksByPeer, expiryHeap, activeLeaseCount, activeCount, targetPeer };
}

function legacyTick(state, peerId, nowMs, leaseMs) {
  for (const task of state.tasks.values()) {
    if (task.status === 'LEASED' && task.lease_until <= nowMs) {
      task.status = 'QUEUED';
      task.peer_id = null;
      task.lease_until = null;
    }
  }
  for (const task of state.tasks.values()) {
    if (task.status === 'LEASED' && task.peer_id === peerId) task.lease_until = nowMs + leaseMs;
  }
}

function isCurrentLease(entry, task) {
  return Boolean(task && task.status === 'LEASED' &&
    task.peer_id === entry.peer_id &&
    task.lease_until === entry.lease_until &&
    (task.fence_token || 0) === entry.fence_token);
}

function indexedTick(state, peerId, nowMs, leaseMs) {
  const { tasks, leasedTasksByPeer, expiryHeap } = state;
  while (expiryHeap.length > 0) {
    const entry = expiryHeap[0];
    const task = tasks.get(entry.task_id);
    if (!isCurrentLease(entry, task)) {
      heapPop(expiryHeap);
      continue;
    }
    if (entry.lease_until > nowMs) break;
    heapPop(expiryHeap);
    const ids = leasedTasksByPeer.get(task.peer_id);
    if (ids && ids.delete(task.task_id)) state.activeLeaseCount -= 1;
    if (ids && ids.size === 0) leasedTasksByPeer.delete(task.peer_id);
    task.status = 'QUEUED';
    task.peer_id = null;
    task.lease_until = null;
  }

  const peerTaskIds = leasedTasksByPeer.get(peerId);
  if (peerTaskIds) {
    for (const taskId of [...peerTaskIds]) {
      const task = tasks.get(taskId);
      if (!task || task.status !== 'LEASED' || task.peer_id !== peerId) {
        if (peerTaskIds.delete(taskId)) state.activeLeaseCount -= 1;
        continue;
      }
      task.lease_until = nowMs + leaseMs;
      heapPush(expiryHeap, {
        task_id: task.task_id, peer_id: task.peer_id,
        lease_until: task.lease_until, fence_token: task.fence_token || 0
      });
    }
    if (peerTaskIds.size === 0) leasedTasksByPeer.delete(peerId);
  }

  if (expiryHeap.length > Math.max(64, state.activeLeaseCount * 4)) {
    expiryHeap.length = 0;
    for (const [ownerId, taskIds] of leasedTasksByPeer) {
      for (const taskId of taskIds) {
        const task = tasks.get(taskId);
        if (task && task.status === 'LEASED' && task.peer_id === ownerId) {
          heapPush(expiryHeap, {
            task_id: task.task_id, peer_id: task.peer_id,
            lease_until: task.lease_until, fence_token: task.fence_token || 0
          });
        }
      }
    }
  }
}

function snapshot(state) {
  return [...state.tasks.values()]
    .map(task => [task.task_id, task.status, task.peer_id, task.lease_until, task.fence_token])
    .sort((a, b) => a[0].localeCompare(b[0]));
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
}

function measure(fn) {
  const start = performance.now();
  fn();
  return performance.now() - start;
}

function runBenchmark(options = {}) {
  const config = {
    tasks: options.tasks || [1000, 5000, 10000],
    peers: options.peers || [8, 32],
    rounds: options.rounds || 15,
    burst: options.burst || 10
  };
  const leaseMs = 60000;
  const results = [];

  for (const taskCount of config.tasks) {
    for (const peerCount of config.peers) {
      const baselineMs = [];
      const indexedMs = [];
      let fixtureInfo = null;

      for (let round = 0; round < config.rounds + 2; round += 1) {
        const nowMs = 1800000000000;
        const baseline = buildFixture(taskCount, peerCount, nowMs, leaseMs);
        const indexed = buildFixture(taskCount, peerCount, nowMs, leaseMs);
        fixtureInfo = {
          taskCount,
          peerCount,
          activeLeases: baseline.activeCount,
          targetPeerLeases: baseline.leasedTasksByPeer.get(baseline.targetPeer)?.size || 0
        };
        const runBaseline = () => {
          for (let i = 0; i < config.burst; i += 1) {
            legacyTick(baseline, baseline.targetPeer, nowMs + i, leaseMs);
          }
        };
        const runIndexed = () => {
          for (let i = 0; i < config.burst; i += 1) {
            indexedTick(indexed, indexed.targetPeer, nowMs + i, leaseMs);
          }
        };

        let legacyElapsed;
        let indexedElapsed;
        if (round % 2 === 0) {
          legacyElapsed = measure(runBaseline);
          indexedElapsed = measure(runIndexed);
        } else {
          indexedElapsed = measure(runIndexed);
          legacyElapsed = measure(runBaseline);
        }
        if (round >= 2) {
          baselineMs.push(legacyElapsed / config.burst);
          indexedMs.push(indexedElapsed / config.burst);
        }
        const expected = snapshot(baseline);
        const actual = snapshot(indexed);
        if (JSON.stringify(expected) !== JSON.stringify(actual)) {
          throw new Error('semantic mismatch for tasks=' + taskCount + ', peers=' + peerCount + ', round=' + round);
        }
      }

      const baselineMedian = percentile(baselineMs, 0.5);
      const indexedMedian = percentile(indexedMs, 0.5);
      results.push({
        ...fixtureInfo,
        warmupRounds: 2,
        measuredRounds: config.rounds,
        heartbeatBurst: config.burst,
        baselineScanMedianMsPerHeartbeat: Number(baselineMedian.toFixed(6)),
        baselineScanP95MsPerHeartbeat: Number(percentile(baselineMs, 0.95).toFixed(6)),
        indexedMedianMsPerHeartbeat: Number(indexedMedian.toFixed(6)),
        indexedP95MsPerHeartbeat: Number(percentile(indexedMs, 0.95).toFixed(6)),
        medianSpeedup: Number((baselineMedian / Math.max(indexedMedian, 0.000001)).toFixed(2)),
        semanticEquivalence: true
      });
    }
  }

  return {
    schema: 'heavenzfire.peerlink-lease-benchmark.v1',
    benchmarkType: 'in-process algorithm microbenchmark',
    generatedAt: new Date().toISOString(),
    runtime: { node: process.version, platform: process.platform, arch: process.arch },
    host: { cpuCount: os.cpus().length, cpuModel: os.cpus()[0]?.model || 'unknown' },
    methodology: {
      comparedImplementations: ['legacy full-task scan', 'indexed per-peer set plus min-heap'],
      activeLeaseRatio: 0.5,
      workload: 'repeated heartbeat burst with all initial leases unexpired; target-peer leases are ordered behind an earlier live heap root to exercise stale-entry accumulation and compaction',
      journalFsyncIncluded: false,
      httpIncluded: false,
      modelInferenceIncluded: false,
      memoryAndNetworkMeasurements: false,
      correctness: 'final task status, owner, deadline, and fencing-token snapshots must match exactly'
    },
    configuration: config,
    results
  };
}

if (require.main === module) {
  try {
    const options = parseArgs(process.argv.slice(2));
    process.stdout.write(JSON.stringify(runBenchmark(options), null, 2) + '\n');
  } catch (error) {
    process.stderr.write((error.stack || error.message) + '\n');
    process.exitCode = 1;
  }
}

module.exports = { parseArgs, percentile, runBenchmark };
