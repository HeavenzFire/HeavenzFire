'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { makeProfileGraph } = require('./36-point-recursive-field.cjs');

function digest(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function comparators(graph) {
  const ids = graph.nodes.map(n => n.id);
  const ring = ids.map((id, i) => ({ from: id, to: ids[(i + 1) % ids.length] }));
  const complete = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) complete.push({ from: ids[i], to: ids[j] });
  return [
    { id: '36-point-gyroid-braid', edges: graph.edges },
    { id: '36-node-ring-baseline', edges: ring },
    { id: '36-node-complete-graph-baseline', edges: complete }
  ];
}
function solve(nodes, edges, options = {}) {
  const maxIterations = options.maxIterations ?? 256;
  const tolerance = options.tolerance ?? 1e-9;
  const damping = options.damping ?? 0.65;
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const neighbors = nodes.map(() => new Set());
  for (const edge of edges) {
    const a = index.get(edge.from), b = index.get(edge.to);
    if (a === undefined || b === undefined || a === b) throw new Error('invalid_comparator_edge');
    neighbors[a].add(b); neighbors[b].add(a);
  }
  const base = nodes.map(n => n.gyroidValue / 3);
  let values = base.slice(), delta = Infinity, iterations = 0;
  const started = performance.now();
  for (let k = 1; k <= maxIterations; k++) {
    const next = values.map((value, i) => {
      const adjacent = [...neighbors[i]];
      const mean = adjacent.length ? adjacent.reduce((s, j) => s + values[j], 0) / adjacent.length : base[i];
      const target = 0.75 * mean + 0.25 * base[i];
      return damping * value + (1 - damping) * target;
    });
    delta = Math.max(...next.map((v, i) => Math.abs(v - values[i])));
    values = next; iterations = k;
    if (delta <= tolerance) break;
  }
  const durationMs = performance.now() - started;
  return {
    iterations, converged: delta <= tolerance, finalMaxDelta: delta,
    durationMs, nodeCount: nodes.length, edgeCount: edges.length,
    degree: {
      min: Math.min(...neighbors.map(n => n.size)),
      max: Math.max(...neighbors.map(n => n.size)),
      mean: neighbors.reduce((s, n) => s + n.size, 0) / neighbors.length
    },
    stateSha256: digest(values.map(v => Number(v.toFixed(12))))
  };
}
function median(xs) {
  const a = xs.slice().sort((x, y) => x - y);
  return a[Math.floor(a.length / 2)];
}
function runComparativeBenchmark(options = {}) {
  const trials = options.trials ?? 7;
  const warmups = options.warmups ?? 2;
  if (!Number.isInteger(trials) || trials < 3 || trials > 31) throw new RangeError('trials must be 3..31');
  if (!Number.isInteger(warmups) || warmups < 0 || warmups > 10) throw new RangeError('warmups must be 0..10');
  const graph = makeProfileGraph();
  const candidates = comparators(graph);
  const results = candidates.map(candidate => {
    for (let i = 0; i < warmups; i++) solve(graph.nodes, candidate.edges);
    const runs = Array.from({ length: trials }, () => solve(graph.nodes, candidate.edges));
    const reference = runs[0];
    if (runs.some(r => r.stateSha256 !== reference.stateSha256 || r.iterations !== reference.iterations || r.converged !== reference.converged)) {
      throw new Error('non_deterministic_comparator_result:' + candidate.id);
    }
    return {
      id: candidate.id, edgeCount: candidate.edges.length,
      converged: reference.converged, iterations: reference.iterations,
      finalMaxDelta: reference.finalMaxDelta, stateSha256: reference.stateSha256,
      degree: reference.degree,
      timing: { trials, warmups, medianMs: median(runs.map(r => r.durationMs)), minMs: Math.min(...runs.map(r => r.durationMs)), maxMs: Math.max(...runs.map(r => r.durationMs)) }
    };
  });
  const report = {
    schema: 'heavenzfire.azrael.topology-comparison.v1',
    mode: 'LOCAL_SYNTHETIC_COMPARATIVE_BENCHMARK',
    createdAt: new Date().toISOString(),
    workload: {
      nodeCount: graph.nodeCount, initialState: 'gyroidValue / 3',
      updateRule: 'synchronous: x_next = damping*x + (1-damping)*(0.75*neighborMean + 0.25*base)',
      damping: 0.65, tolerance: 1e-9, maxIterations: 256,
      sameSolverAndInitialState: true, warmups, trials
    },
    candidates: results,
    interpretation: {
      measures: ['topology edge count', 'degree distribution', 'convergence iterations', 'final delta', 'runtime distribution', 'deterministic state digest'],
      doesNotEstablish: ['general computational superiority', 'quantum advantage', 'physical field behavior', 'energy efficiency', 'performance on other workloads'],
      timingWarning: 'Microbenchmark timings are machine- and load-dependent; compare medians only on the same machine and repeat under controlled load.'
    }
  };
  report.reportSha256 = digest(report);
  return report;
}
if (require.main === module) {
  const report = runComparativeBenchmark();
  const dir = path.join(__dirname, 'reports');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'topology-comparison-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
  fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  process.stdout.write(JSON.stringify({ status: 'completed', report: file, reportSha256: report.reportSha256, candidates: report.candidates }, null, 2) + '\n');
}
module.exports = { comparators, solve, runComparativeBenchmark };
