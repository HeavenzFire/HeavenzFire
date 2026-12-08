'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { createEngine, embedTask, torusDistance } = require('./gtie-engine.cjs');

function baselineRoute(task, nodes) {
  const point = embedTask(task);
  return nodes.map(node => ({ id: node.id, distance: torusDistance(point, node.point) }))
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id))[0];
}
function boundedInteger(value, fallback, min, max) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
}
function createRng(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled(items, random) {
  const result = items.slice();
  for (let index = result.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}
function summarize(values) {
  if (!Array.isArray(values) || values.length === 0 || values.some(value => !Number.isFinite(value))) {
    throw new TypeError('summary_requires_finite_values');
  }
  const sorted = values.slice().sort((a, b) => a - b);
  const median = sorted.length % 2
    ? sorted[Math.floor(sorted.length / 2)]
    : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  const p95 = sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)];
  return {
    samples: values.length,
    meanMs: Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(3)),
    medianMs: Number(median.toFixed(3)),
    p95Ms: Number(p95.toFixed(3)),
    minMs: Number(sorted[0].toFixed(3)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(3))
  };
}
function runBenchmark(options = {}) {
  const engine = options.engine || createEngine({ topologySize: 16 });
  const nodes = engine.topology();
  const count = boundedInteger(options.count ?? process.env.GTIE_BENCH_TASKS, 2000, 100, 20000);
  const rounds = boundedInteger(options.rounds ?? process.env.GTIE_BENCH_ROUNDS, 7, 3, 30);
  const rawSeed = options.seed ?? process.env.GTIE_BENCH_SEED;
  const seed = Number.isInteger(Number(rawSeed)) ? Number(rawSeed) >>> 0 : 20261203;
  const warmupCount = Math.min(200, count);
  const tasks = Array.from({ length: count }, (_, index) => 'GTIE deterministic benchmark task #' + index);
  const random = createRng(seed);
  const baselineRuns = [], gtieRuns = [], roundDetails = [];
  let baselineChecksum = 0, gtieChecksum = 0;

  for (let index = 0; index < warmupCount; index++) {
    baselineRoute(tasks[index], nodes);
    engine.route(tasks[index]);
  }
  for (let round = 0; round < rounds; round++) {
    let baselineDuration = 0, gtieDuration = 0, baselineFirstPairs = 0;
    const order = shuffled(tasks, random);
    for (const task of order) {
      const baselineFirst = random() < 0.5;
      const firstStart = performance.now();
      if (baselineFirst) {
        baselineFirstPairs++;
        const result = baselineRoute(task, nodes);
        baselineDuration += performance.now() - firstStart;
        baselineChecksum += result.id.charCodeAt(result.id.length - 1) + result.distance;
        const secondStart = performance.now();
        const routed = engine.route(task);
        gtieDuration += performance.now() - secondStart;
        gtieChecksum += routed.lane.charCodeAt(routed.lane.length - 1) + routed.score;
      } else {
        const result = engine.route(task);
        gtieDuration += performance.now() - firstStart;
        gtieChecksum += result.lane.charCodeAt(result.lane.length - 1) + result.score;
        const secondStart = performance.now();
        const routed = baselineRoute(task, nodes);
        baselineDuration += performance.now() - secondStart;
        baselineChecksum += routed.id.charCodeAt(routed.id.length - 1) + routed.distance;
      }
    }
    baselineRuns.push(baselineDuration);
    gtieRuns.push(gtieDuration);
    roundDetails.push({
      round: round + 1,
      tasks: count,
      baselineFirstPairs,
      gtieFirstPairs: count - baselineFirstPairs,
      baselineDurationMs: Number(baselineDuration.toFixed(3)),
      gtieDurationMs: Number(gtieDuration.toFixed(3))
    });
  }
  const baseline = summarize(baselineRuns);
  const gtie = summarize(gtieRuns);
  return {
    schemaVersion: 2,
    benchmark: 'gtie-routing-randomized-paired',
    generatedAt: new Date().toISOString(),
    runtime: process.version,
    topologyNodes: nodes.length,
    design: {
      tasksPerRound: count,
      rounds,
      warmupTasks: warmupCount,
      seed,
      pairOrder: 'seeded randomized baseline-first or GTIE-first for each matched task',
      measurements: 'sum of per-call wall-clock durations within each round'
    },
    results: {
      baselineTorusNearest: baseline,
      gtieGyroidTorus: gtie,
      medianSpeedupRatio: Number((baseline.medianMs / Math.max(gtie.medianMs, 0.000001)).toFixed(4)),
      baselineChecksum: Number(baselineChecksum.toFixed(6)),
      gtieChecksum: Number(gtieChecksum.toFixed(6))
    },
    rounds: roundDetails,
    interpretation: 'Routing computation only. Repeated randomized paired trials reduce fixed-order bias but do not measure model quality or end-to-end inference performance. A speedup ratio above 1 means GTIE was faster; below 1 means the baseline was faster.'
  };
}
function main() {
  const report = runBenchmark();
  const reportDir = path.join(__dirname, 'reports');
  fs.mkdirSync(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, 'routing-benchmark-latest.json');
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  process.stdout.write(JSON.stringify({ ...report, reportPath }, null, 2) + '\n');
}
if (require.main === module) main();
module.exports = { createRng, runBenchmark, shuffled, summarize };
