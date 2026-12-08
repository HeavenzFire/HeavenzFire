'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { performance } = require('node:perf_hooks');
const { createEngine, embedTask, torusDistance } = require('./gtie-engine.cjs');

function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(items, random) {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function summarize(values) {
  if (!values.length || values.some(value => !Number.isFinite(value))) throw new TypeError('finite_samples_required');
  const sorted = values.slice().sort((a, b) => a - b);
  const sum = values.reduce((total, value) => total + value, 0);
  const median = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  return {
    samples: values.length,
    meanMs: Number((sum / values.length).toFixed(4)),
    medianMs: Number(median.toFixed(4)),
    p95Ms: Number(sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)].toFixed(4)),
    minMs: Number(sorted[0].toFixed(4)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(4))
  };
}
function baselineRoute(task, nodes) {
  const point = embedTask(task);
  const ranked = nodes.map(node => ({ id: node.id, distance: torusDistance(point, node.point) }))
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
  return ranked[0];
}
function makeLoadProvider(nodes) {
  const loads = new Map(nodes.map((node, index) => [
    node.id, Number((((index * 37 + 13) % 101) / 100).toFixed(2))
  ]));
  return id => loads.get(id) || 0;
}
function memorySnapshot() {
  const memory = process.memoryUsage();
  return {
    rssMb: Number((memory.rss / 1048576).toFixed(2)),
    heapUsedMb: Number((memory.heapUsed / 1048576).toFixed(2)),
    externalMb: Number((memory.external / 1048576).toFixed(2)),
    systemFreeRamMb: Number((os.freemem() / 1048576).toFixed(2))
  };
}
function routeMetrics(task, baseline, gtie) {
  return {
    baselineLane: baseline.id,
    gtieLane: gtie.lane,
    laneAgreement: baseline.id === gtie.lane,
    baselineDistance: baseline.distance,
    gtieDistance: gtie.torusDistance,
    distanceRegret: gtie.torusDistance - baseline.distance,
    gyroidResidual: gtie.gyroidResidual,
    graphPathLength: gtie.graphPath.length,
    gtieScore: gtie.score,
    observedLoad: gtie.observedLoad
  };
}
function evaluateScenario(engine, tasks, options = {}) {
  const nodes = engine.topology();
  const rounds = options.rounds || 9;
  const seed = options.seed >>> 0;
  const loadProvider = options.loadProvider || null;
  const routeOptions = loadProvider ? { loadProvider } : {};
  const scenario = options.name || 'neutral-zero-load';
  const random = createRng(seed);
  const baselineTimes = [], gtieTimes = [], baselineCallTimes = [], gtieCallTimes = [], roundRows = [];
  const quality = { matches: 0, distanceRegretSum: 0, distanceRegretMax: -Infinity, graphPathHops: 0, loadInfluencedRoutes: 0 };
  const warmup = tasks.slice(0, Math.min(100, tasks.length));
  for (const task of warmup) { baselineRoute(task, nodes); engine.route(task, routeOptions); }

  for (let round = 0; round < rounds; round++) {
    const order = shuffle(tasks, random);
    let baselineTotal = 0, gtieTotal = 0, baselineFirst = 0;
    for (const task of order) {
      const baselineFirstThisPair = random() < 0.5;
      let baseline, gtie, start, elapsed;
      if (baselineFirstThisPair) {
        baselineFirst++;
        start = performance.now(); baseline = baselineRoute(task, nodes); elapsed = performance.now() - start; baselineTotal += elapsed; baselineCallTimes.push(elapsed);
        start = performance.now(); gtie = engine.route(task, routeOptions); elapsed = performance.now() - start; gtieTotal += elapsed; gtieCallTimes.push(elapsed);
      } else {
        start = performance.now(); gtie = engine.route(task, routeOptions); elapsed = performance.now() - start; gtieTotal += elapsed; gtieCallTimes.push(elapsed);
        start = performance.now(); baseline = baselineRoute(task, nodes); elapsed = performance.now() - start; baselineTotal += elapsed; baselineCallTimes.push(elapsed);
      }
      const metric = routeMetrics(task, baseline, gtie);
      if (metric.laneAgreement) quality.matches++;
      quality.distanceRegretSum += metric.distanceRegret;
      quality.distanceRegretMax = Math.max(quality.distanceRegretMax, metric.distanceRegret);
      quality.graphPathHops += Math.max(0, metric.graphPathLength - 1);
      if (metric.observedLoad > 0) quality.loadInfluencedRoutes++;
    }
    baselineTimes.push(baselineTotal);
    gtieTimes.push(gtieTotal);
    roundRows.push({
      round: round + 1, taskCount: tasks.length, baselineFirstPairs: baselineFirst,
      gtieFirstPairs: tasks.length - baselineFirst,
      baselineWallMs: Number(baselineTotal.toFixed(4)), gtieWallMs: Number(gtieTotal.toFixed(4))
    });
  }

  // Longer, separate CPU passes reduce timer quantization for these very short routing functions.
  const cpuRepeats = 30;
  const cpuOrder = random() < 0.5 ? ['baseline', 'gtie'] : ['gtie', 'baseline'];
  const cpu = {};
  for (const algorithm of cpuOrder) {
    const beforeCpu = process.cpuUsage();
    const beforeWall = performance.now();
    for (let repeat = 0; repeat < cpuRepeats; repeat++) {
      for (const task of tasks) {
        if (algorithm === 'baseline') baselineRoute(task, nodes);
        else engine.route(task, routeOptions);
      }
    }
    const elapsedCpu = process.cpuUsage(beforeCpu);
    cpu[algorithm] = {
      totalCpuMs: Number(((elapsedCpu.user + elapsedCpu.system) / 1000).toFixed(3)),
      wallMs: Number((performance.now() - beforeWall).toFixed(3)),
      calls: tasks.length * cpuRepeats
    };
  }
  const totalPairs = tasks.length * rounds;
  const baselineRound = summarize(baselineTimes), gtieRound = summarize(gtieTimes);
  const baselinePerCall = summarize(baselineCallTimes), gtiePerCall = summarize(gtieCallTimes);
  return {
    name: scenario,
    design: { pairedCalls: totalPairs, tasksPerRound: tasks.length, rounds, randomizedPairOrder: true, cpuRepeats },
    timing: {
      baselinePerCall, gtiePerCall, baselineRoundTotal: baselineRound, gtieRoundTotal: gtieRound,
      medianSpeedupRatio: Number((baselineRound.medianMs / Math.max(gtieRound.medianMs, 0.000001)).toFixed(4))
    },
    cpu: {
      baseline: { ...cpu.baseline, cpuMsPerCall: Number((cpu.baseline.totalCpuMs / cpu.baseline.calls).toFixed(6)) },
      gtie: { ...cpu.gtie, cpuMsPerCall: Number((cpu.gtie.totalCpuMs / cpu.gtie.calls).toFixed(6)) }
    },
    routing: {
      laneAgreementRate: Number((quality.matches / totalPairs).toFixed(4)),
      differingLaneRate: Number((1 - quality.matches / totalPairs).toFixed(4)),
      meanDistanceRegret: Number((quality.distanceRegretSum / totalPairs).toFixed(8)),
      maxDistanceRegret: Number(quality.distanceRegretMax.toFixed(8)),
      meanGraphPathHops: Number((quality.graphPathHops / totalPairs).toFixed(4)),
      loadObservedRoutes: quality.loadInfluencedRoutes
    },
    rounds: roundRows
  };
}
function runEvaluation(options = {}) {
  const engine = options.engine || createEngine({ topologySize: 16 });
  const count = Math.max(100, Math.min(20000, Number(options.count || process.env.GTIE_AB_TASKS || 5000) | 0));
  const rounds = Math.max(3, Math.min(30, Number(options.rounds || process.env.GTIE_AB_ROUNDS || 9) | 0));
  const seed = Number(options.seed ?? process.env.GTIE_AB_SEED ?? 20261206) >>> 0;
  const tasks = Array.from({ length: count }, (_, index) => 'GTIE A/B reproducible task #' + index + ' category=' + (index % 11));
  const nodes = engine.topology();
  const loadProvider = makeLoadProvider(nodes);
  const before = memorySnapshot();
  const neutral = evaluateScenario(engine, tasks, { rounds, seed, name: 'neutral-zero-load' });
  const loaded = evaluateScenario(engine, tasks, { rounds, seed: seed ^ 0x9E3779B9, name: 'synthetic-load-aware', loadProvider });
  const after = memorySnapshot();
  return {
    schemaVersion: 1,
    benchmark: 'gtie-controlled-ab-evaluation',
    generatedAt: new Date().toISOString(),
    runtime: { node: process.version, platform: process.platform, arch: process.arch, cpus: os.cpus().length },
    topology: { nodeCount: nodes.length, logicalLanes: nodes.map(node => node.id) },
    design: {
      tasksPerRound: count, rounds, seed, warmupTasksPerScenario: Math.min(100, count),
      baseline: 'Conventional nearest-node torus routing: SHA-256 task embedding, torus distance, distance/id sort.',
      gtie: 'Same topology and task embedding; gyroid residual and load penalty are included in lane score; graph path is reported.',
      loadScenario: 'Deterministic synthetic per-lane load values in [0,1]; not live machine or service load.',
      cpu: 'process.cpuUsage measured in thirty longer untimed passes per algorithm; per-call CPU is an aggregate estimate, separate from latency timing.',
      memory: 'Process/system snapshots before and after; not per-algorithm isolated allocation attribution.',
      privacy: 'No task text is written to the report; only aggregate routing metrics are persisted.'
    },
    memory: { before, after, deltaRssMb: Number((after.rssMb - before.rssMb).toFixed(2)), deltaHeapUsedMb: Number((after.heapUsedMb - before.heapUsedMb).toFixed(2)) },
    scenarios: [neutral, loaded],
    interpretation: 'This evaluates routing computation and route-selection tradeoffs only. Synthetic load is not measured host load. CPU and memory figures are process-level estimates. It does not establish model quality, energy savings, end-to-end inference gains, or production readiness.'
  };
}
function main() {
  const report = runEvaluation();
  const dir = path.join(__dirname, 'reports');
  fs.mkdirSync(dir, { recursive: true });
  const latest = path.join(dir, 'ab-evaluation-latest.json');
  const stamped = path.join(dir, 'ab-evaluation-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
  const payload = JSON.stringify(report, null, 2) + '\n';
  fs.writeFileSync(stamped, payload, { flag: 'wx' });
  fs.writeFileSync(latest, payload);
  process.stdout.write(JSON.stringify({ ...report, reportPaths: { latest, stamped } }, null, 2) + '\n');
}
if (require.main === module) main();
module.exports = { baselineRoute, createRng, evaluateScenario, makeLoadProvider, runEvaluation, summarize };
