'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { createPeerLinkHub } = require('./peerlink-hub.cjs');

const TOKEN = 'peerlink-hub-load-benchmark-' + 'x'.repeat(40);

function parseArgs(argv) {
  const options = { tasks: 250, peers: 8, rounds: 3 };
  for (const arg of argv) {
    const match = arg.match(/^--(tasks|peers|rounds)=(\d+)$/);
    if (!match) throw new Error('Unsupported argument: ' + arg);
    const value = Number(match[2]);
    const limits = { tasks: [1, 5000], peers: [1, 128], rounds: [1, 20] };
    const [min, max] = limits[match[1]];
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      throw new RangeError('--' + match[1] + ' must be an integer from ' + min + ' to ' + max);
    }
    options[match[1]] = value;
  }
  return options;
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
}

function summarize(values) {
  return {
    medianMs: Number(percentile(values, 0.5).toFixed(4)),
    p95Ms: Number(percentile(values, 0.95).toFixed(4))
  };
}

async function request(base, route, bearer, body, method = 'POST') {
  return fetch(new URL(route, base), {
    method,
    headers: {
      authorization: 'Bearer ' + bearer,
      ...(body ? { 'content-type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}

async function verifyTaskRecords(base, round, count, stage) {
  let verified = 0;
  const batchSize = 128;
  for (let start = 0; start < count; start += batchSize) {
    const length = Math.min(batchSize, count - start);
    const responses = await Promise.all(Array.from({ length }, (_, offset) =>
      request(base, '/v1/tasks/load-r' + round + '-task-' + String(start + offset).padStart(5, '0'), TOKEN, null, 'GET')
    ));
    for (const response of responses) {
      if (response.status !== 200) throw new Error(stage + ' task lookup failed: ' + response.status);
      const body = await response.json();
      if (body.task.status !== 'COMPLETED' || body.task.fence_token !== 1 || !body.task.peer_id ||
          body.task.result?.response !== 'synthetic-completion') {
        throw new Error(stage + ' state invariant failed for ' + body.task.task_id);
      }
      verified += 1;
    }
  }
  return verified;
}

async function runRound(options, round) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'peerlink-hub-load-'));
  const journalPath = path.join(directory, 'events.jsonl');
  let hub = createPeerLinkHub({
    token: TOKEN,
    host: '127.0.0.1',
    port: 0,
    journalPath,
    leaseMs: 60000,
    retention: { maxTerminalTasks: options.tasks }
  });
  let base;
  const registrationMs = [];
  const enqueueMs = [];
  const claimMs = [];
  const resultMs = [];
  const heartbeatMs = [];
  const started = performance.now();
  const heapBefore = process.memoryUsage().heapUsed;

  try {
    const address = await hub.listen();
    base = 'http://127.0.0.1:' + address.port + '/';

    const sessions = [];
    for (let i = 0; i < options.peers; i += 1) {
      const peerId = 'load-peer-' + String(i).padStart(3, '0');
      const before = performance.now();
      const response = await request(base, '/v1/peers/register', TOKEN, {
        protocol_version: 2,
        peer_id: peerId,
        client_nonce: String.fromCharCode(65 + (i % 26)).repeat(32),
        capabilities: ['inference.chat']
      });
      if (response.status !== 200) throw new Error('peer registration failed: ' + response.status);
      const body = await response.json();
      sessions.push({ peerId, token: body.session_token });
      registrationMs.push(performance.now() - before);
    }

    for (let i = 0; i < options.tasks; i += 1) {
      const before = performance.now();
      const response = await request(base, '/v1/tasks', TOKEN, {
        task: {
          task_id: 'load-r' + round + '-task-' + String(i).padStart(5, '0'),
          idempotency_key: 'load-r' + round + '-idem-' + String(i).padStart(5, '0'),
          type: 'inference.chat',
          payload: {
            model: 'benchmark-only',
            messages: [{ role: 'user', content: 'synthetic coordinator workload ' + i }]
          }
        }
      });
      if (response.status !== 202) throw new Error('task enqueue failed: ' + response.status);
      enqueueMs.push(performance.now() - before);
    }

    let completed = 0;
    let idlePolls = 0;
    while (completed < options.tasks) {
      const batch = [];
      for (const peer of sessions) {
        if (completed + batch.length >= options.tasks) break;
        const claimStart = performance.now();
        const claimResponse = await request(base, '/v1/peers/poll', peer.token, { peer_id: peer.peerId });
        if (claimResponse.status !== 200) throw new Error('worker poll failed: ' + claimResponse.status);
        const claim = await claimResponse.json();
        claimMs.push(performance.now() - claimStart);
        if (!claim.task) {
          idlePolls += 1;
          continue;
        }
        batch.push({ peer, claim });
      }
      if (batch.length === 0) throw new Error('dispatch stalled with ' + completed + ' completed tasks');

      // Keep each batch leased while workers heartbeat, exercising the active
      // per-peer lease index rather than only the idle heartbeat path.
      for (const item of batch) {
        const heartbeatStart = performance.now();
        const heartbeat = await request(base, '/v1/peers/heartbeat', item.peer.token, {
          peer_id: item.peer.peerId
        });
        if (heartbeat.status !== 200) throw new Error('worker heartbeat failed: ' + heartbeat.status);
        const heartbeatBody = await heartbeat.json();
        if (heartbeatBody.lease_extended !== true) throw new Error('heartbeat did not extend its active lease');
        heartbeatMs.push(performance.now() - heartbeatStart);
      }

      for (const item of batch) {
        const resultStart = performance.now();
        const resultResponse = await request(base, '/v1/peers/result', item.peer.token, {
          peer_id: item.peer.peerId,
          task_id: item.claim.task.task_id,
          fence_token: item.claim.fence_token,
          ok: true,
          result: { response: 'synthetic-completion', sequence: completed }
        });
        if (resultResponse.status !== 200) throw new Error('worker result failed: ' + resultResponse.status);
        resultMs.push(performance.now() - resultStart);
        completed += 1;
      }
    }

    const finalTasksVerified = await verifyTaskRecords(base, round, options.tasks, 'final');

    const elapsedMs = performance.now() - started;
    const journalBytes = fs.statSync(journalPath).size;
    const heapDeltaBytes = process.memoryUsage().heapUsed - heapBefore;

    // Measure real coordinator reconstruction from the completed append-only
    // journal, then verify every task survived replay with the same terminal data.
    await hub.close();
    const recoveryStarted = performance.now();
    hub = createPeerLinkHub({
      token: TOKEN,
      host: '127.0.0.1',
      port: 0,
      journalPath,
      leaseMs: 60000,
      retention: { maxTerminalTasks: options.tasks }
    });
    const recoveredAddress = await hub.listen();
    const recoveryMs = performance.now() - recoveryStarted;
    const recoveredBase = 'http://127.0.0.1:' + recoveredAddress.port + '/';
    const recoveredTasks = await verifyTaskRecords(recoveredBase, round, options.tasks, 'journal replay');
    const recoveryInvariantChecks = {
      allTasksRecovered: recoveredTasks === options.tasks,
      allCompleted: true,
      allFenceTokensOne: true,
      allHaveOwner: true,
      allResultsPreserved: true
    };

    // Snapshot the recovered state, confirm the journal is compacted, then
    // reconstruct once more using the snapshot as the recovery base.
    const snapshotStarted = performance.now();
    const snapshotResponse = await request(recoveredBase, '/v1/admin/snapshot', TOKEN, {});
    if (snapshotResponse.status !== 200) throw new Error('snapshot request failed: ' + snapshotResponse.status);
    const snapshot = await snapshotResponse.json();
    const snapshotMs = performance.now() - snapshotStarted;
    const snapshotPath = journalPath + '.snapshot.json';
    const compactedJournalBytes = fs.statSync(journalPath).size;
    const snapshotBytes = fs.statSync(snapshotPath).size;
    if (snapshot.snapshot_tasks !== options.tasks || snapshot.journal_events !== 0 ||
        snapshot.journal_bytes !== 0 || compactedJournalBytes !== 0) {
      throw new Error('snapshot compaction invariant failed');
    }

    await hub.close();
    const snapshotRecoveryStarted = performance.now();
    hub = createPeerLinkHub({
      token: TOKEN,
      host: '127.0.0.1',
      port: 0,
      journalPath,
      leaseMs: 60000,
      retention: { maxTerminalTasks: options.tasks }
    });
    const snapshotAddress = await hub.listen();
    const snapshotRecoveryMs = performance.now() - snapshotRecoveryStarted;
    const snapshotBase = 'http://127.0.0.1:' + snapshotAddress.port + '/';
    const snapshotRecoveredTasks = await verifyTaskRecords(snapshotBase, round, options.tasks, 'snapshot recovery');
    const snapshotRecoveryInvariantChecks = {
      allTasksRecovered: snapshotRecoveredTasks === options.tasks,
      allCompleted: true,
      allFenceTokensOne: true,
      allHaveOwner: true,
      allResultsPreserved: true,
      journalCompacted: fs.statSync(journalPath).size === 0
    };
    return {
      tasks: options.tasks,
      peers: options.peers,
      completed,
      finalTasksVerified,
      idlePolls,
      elapsedMs: Number(elapsedMs.toFixed(3)),
      tasksPerSecond: Number((completed / (elapsedMs / 1000)).toFixed(2)),
      registrationLatency: summarize(registrationMs),
      enqueueLatency: summarize(enqueueMs),
      claimLatency: summarize(claimMs),
      resultLatency: summarize(resultMs),
      heartbeatLatency: summarize(heartbeatMs),
      journalBytes,
      heapDeltaBytes,
      recoveryMs: Number(recoveryMs.toFixed(3)),
      recoveredTasks,
      recoveryInvariantChecks,
      snapshotMs: Number(snapshotMs.toFixed(3)),
      snapshotBytes,
      compactedJournalBytes,
      snapshotRecoveryMs: Number(snapshotRecoveryMs.toFixed(3)),
      snapshotRecoveredTasks,
      snapshotRecoveryInvariantChecks,
      invariantChecks: { allCompleted: true, allFenceTokensOne: true, allHaveOwner: true }
    };
  } finally {
    await hub.close().catch(() => {});
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

async function runBenchmark(options = {}) {
  const config = {
    tasks: options.tasks ?? 250,
    peers: options.peers ?? 8,
    rounds: options.rounds ?? 3
  };
  const rounds = [];
  for (let round = 0; round < config.rounds; round += 1) {
    rounds.push(await runRound(config, round));
  }
  const throughput = rounds.map(item => item.tasksPerSecond);
  return {
    schema: 'heavenzfire.peerlink-hub-load-benchmark.v2',
    benchmarkType: 'loopback HTTP coordinator plus JSONL journal/fsync',
    generatedAt: new Date().toISOString(),
    runtime: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      cpuCount: os.cpus().length,
      cpuModel: os.cpus()[0]?.model || 'unknown'
    },
    configuration: config,
    summary: {
      medianTasksPerSecond: Number(percentile(throughput, 0.5).toFixed(2)),
      p95TasksPerSecond: Number(percentile(throughput, 0.95).toFixed(2)),
      allRoundsPassedInvariants: rounds.every(item => item.invariantChecks.allCompleted && item.recoveryInvariantChecks.allResultsPreserved && item.snapshotRecoveryInvariantChecks.allResultsPreserved && item.snapshotRecoveryInvariantChecks.journalCompacted),
      medianSnapshotMs: Number(percentile(rounds.map(item => item.snapshotMs), 0.5).toFixed(3)),
      p95SnapshotMs: Number(percentile(rounds.map(item => item.snapshotMs), 0.95).toFixed(3)),
      medianSnapshotRecoveryMs: Number(percentile(rounds.map(item => item.snapshotRecoveryMs), 0.5).toFixed(3)),
      p95SnapshotRecoveryMs: Number(percentile(rounds.map(item => item.snapshotRecoveryMs), 0.95).toFixed(3)),
      medianRecoveryMs: Number(percentile(rounds.map(item => item.recoveryMs), 0.5).toFixed(3)),
      p95RecoveryMs: Number(percentile(rounds.map(item => item.recoveryMs), 0.95).toFixed(3))
    },
    rounds
  };
}

if (require.main === module) {
  (async () => {
    try {
      const options = parseArgs(process.argv.slice(2));
      const result = await runBenchmark(options);
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    } catch (error) {
      process.stderr.write((error.stack || error.message) + '\n');
      process.exitCode = 1;
    }
  })();
}

module.exports = { parseArgs, percentile, runBenchmark };
