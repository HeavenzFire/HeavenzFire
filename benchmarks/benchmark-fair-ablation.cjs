'use strict';
const crypto = require('node:crypto');
const os = require('node:os');
const { performance } = require('node:perf_hooks');
const { decide, BloomFilter, TaskSoA, makeWorkload, compareOutputs } = require('./zero-copy-engine.cjs');

function hash(v) { return crypto.createHash('sha256').update(v).digest('hex'); }
function work(seed, rounds) {
  let v = Buffer.from(seed);
  for (let i = 0; i < rounds; i++) v = crypto.createHash('sha256').update(v).digest();
  return v.toString('hex');
}
function key(t, node, input) {
  return ['benchmark-tenant', 'policy-v1', 'hive-dag-v1', t.op + ':' + node, input].join(':');
}
function run(tasks, { mode, rounds, revoked }) {
  const cache = new Map();
  const bloom = mode === 'combined' ? new BloomFilter(Math.max(64, revoked.size * 2 + 1), 0.001) : null;
  if (bloom) for (const s of revoked) bloom.add(s);
  const soa = mode === 'soa' || mode === 'combined' ? new TaskSoA(tasks.length) : null;
  const outputs = new Array(tasks.length), samples = [];
  let nodes = 0, hits = 0, denied = 0, abstained = 0;
  const stride = Math.max(1, Math.floor(tasks.length / 1000));
  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i], sample = i % stride === 0, start = sample ? performance.now() : 0;
    const state = decide(t);
    const candidate = bloom ? bloom.mightContain(t.signature) : true;
    const isRevoked = candidate && revoked.has(t.signature);
    const finalState = state === 1 && isRevoked ? -1 : state;
    if (soa) soa.write(i, t, finalState);
    if (finalState !== 1) {
      outputs[i] = { state: finalState, result: null };
      if (finalState === -1) denied++; else abstained++;
    } else {
      const nk = key(t, 'normalize', hash(t.canonicalInput));
      let normalized = mode === 'memo' || mode === 'combined' ? cache.get(nk) : undefined;
      if (normalized === undefined) {
        normalized = work(nk, rounds); nodes++;
        if (mode === 'memo' || mode === 'combined') cache.set(nk, normalized);
      } else hits++;
      const ek = key(t, 'execute', hash(normalized + ':' + t.delta));
      let result = mode === 'memo' || mode === 'combined' ? cache.get(ek) : undefined;
      if (result === undefined) {
        result = work(ek, rounds); nodes++;
        if (mode === 'memo' || mode === 'combined') cache.set(ek, result);
      } else hits++;
      outputs[i] = { state: 1, result };
    }
    if (sample) samples.push(performance.now() - start);
  }
  return { outputs, nodes, hits, denied, abstained, samples };
}
function percentile(values, p) {
  const a = [...values].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.ceil(a.length * p) - 1)] || 0;
}
function measure(tasks, opts, trials) {
  const modes = ['baseline', 'soa', 'memo', 'combined'];
  const measurements = Object.fromEntries(modes.map(m => [m, []]));
  let reference;
  for (let t = 0; t < trials; t++) {
    for (const mode of (t % 2 ? [...modes].reverse() : modes)) {
      const start = performance.now(), result = run(tasks, { ...opts, mode });
      const wallMs = performance.now() - start;
      if (!reference) reference = result.outputs;
      if (!compareOutputs(reference, result.outputs)) throw new Error('semantic mismatch: ' + mode);
      measurements[mode].push({ wallMs, nodes: result.nodes, hits: result.hits,
        sampledTaskLatencyMs: result.samples });
    }
  }
  const summary = {};
  for (const mode of modes) {
    const rows = measurements[mode], walls = rows.map(x => x.wallMs);
    const sampled = rows.flatMap(x => x.sampledTaskLatencyMs);
    const median = percentile(walls, .5);
    summary[mode] = {
      medianBatchMs: median, p95BatchMs: percentile(walls, .95),
      p50SampledTaskMs: percentile(sampled, .5),
      p95SampledTaskMs: percentile(sampled, .95),
      p99SampledTaskMs: percentile(sampled, .99),
      tasksPerSecond: tasks.length / (median / 1000),
      medianNodesExecuted: percentile(rows.map(x => x.nodes), .5),
      medianCacheHits: percentile(rows.map(x => x.hits), .5)
    };
  }
  return { taskCount: tasks.length, uniqueDagInputs: opts.uniqueDagInputs,
    semanticEquivalence: true, variants: summary,
    speedupVsBaseline: summary.baseline.medianBatchMs / summary.combined.medianBatchMs };
}
function main() {
  const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => {
    if (v.startsWith('--')) a.push([v.slice(2), all[i + 1]]); return a;
  }, []));
  const count = Number(args.tasks || 20000), rounds = Number(args.rounds || 8), trials = Number(args.trials || 3);
  const unique = (args['unique-dags'] || '20,200,2000,20000').split(',').map(Number);
  const revoked = new Set(Array.from({ length: 97 }, (_, i) => 'revoked-signature-' + i));
  const results = unique.map(n => {
    const tasks = makeWorkload(count, n);
    return measure(tasks, { rounds, revoked, uniqueDagInputs: n }, trials);
  });
  process.stdout.write(JSON.stringify({
    benchmark: 'heavenzfire-fair-ablation-v1',
    environment: { node: process.version, platform: process.platform, arch: process.arch,
      logicalCpus: os.cpus().length },
    config: { tasks: count, rounds, trials, uniqueDagInputs: unique,
      sampledLatencyStride: Math.max(1, Math.floor(count / 1000)),
      latencyNote: 'Sampled per-task execution duration; sampling adds small instrumentation overhead. Batch timing is the primary throughput metric.' },
    results
  }, null, 2) + '\n');
}
if (require.main === module) main();
