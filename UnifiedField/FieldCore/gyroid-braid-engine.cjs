'use strict';

// Gyroid/B3 control-plane prototype. Geometry is precomputed at initialization;
// no PDE solver, numerical integration, or network/worker dispatch occurs here.
// Topology is advisory only: ternary policy remains the sole admission gate.

const { DECISIONS, evaluatePolicy } = require('../FieldCore/ternary-policy-engine.cjs');

const TAU = Math.PI * 2;
const BRAID_MODULUS = 32749; // prime; products stay below Number.MAX_SAFE_INTEGER
const BURAU_T = 2;

function gyroidField(x, y, z) {
  return Math.sin(x) * Math.cos(y) + Math.sin(y) * Math.cos(z) + Math.sin(z) * Math.cos(x);
}

function wrapDelta(a, b) {
  const d = Math.abs(a - b) % TAU;
  return Math.min(d, TAU - d);
}

// A periodic routing heuristic, not an exact surface-constrained geodesic.
function routingCost(a, b, barrierWeight = 1.5) {
  const dx = wrapDelta(a[0], b[0]);
  const dy = wrapDelta(a[1], b[1]);
  const dz = wrapDelta(a[2], b[2]);
  const dp = gyroidField(...a) - gyroidField(...b);
  return dx * dx + dy * dy + dz * dz + barrierWeight * dp * dp;
}

function buildStaticManifold(options = {}) {
  const bins = options.bins ?? 8;
  const workers = options.workers ?? [
    [0, Math.PI / 2, 0],
    [Math.PI, Math.PI / 2, 0],
    [0, 3 * Math.PI / 2, Math.PI],
    [Math.PI, 3 * Math.PI / 2, Math.PI]
  ];
  if (!Number.isInteger(bins) || bins < 2 || bins > 32) throw new RangeError('bins must be 2..32');
  if (!Array.isArray(workers) || workers.length < 1 || workers.length > 64
      || workers.some(p => !Array.isArray(p) || p.length !== 3
        || p.some(v => typeof v !== 'number' || !Number.isFinite(v)))) {
    throw new TypeError('workers must be finite 3D coordinates');
  }
  const routes = new Uint16Array(bins * bins * bins);
  const costs = new Float64Array(bins * bins * bins);
  let index = 0;
  for (let ix = 0; ix < bins; ix++) {
    for (let iy = 0; iy < bins; iy++) {
      for (let iz = 0; iz < bins; iz++) {
        const p = [(ix + 0.5) * TAU / bins, (iy + 0.5) * TAU / bins, (iz + 0.5) * TAU / bins];
        let best = Infinity;
        let selected = 0;
        for (let w = 0; w < workers.length; w++) {
          const cost = routingCost(p, workers[w]);
          if (cost < best) { best = cost; selected = w; }
        }
        routes[index] = selected;
        costs[index] = best;
        index++;
      }
    }
  }
  return Object.freeze({
    bins, workerCount: workers.length,
    workers: workers.map(p => Object.freeze([...p])),
    routes, costs,
    route(x, y, z) {
      for (const v of [x, y, z]) if (!Number.isFinite(v)) throw new TypeError('coordinates must be finite');
      const cell = v => Math.min(bins - 1, Math.floor((((v % TAU) + TAU) % TAU) / TAU * bins));
      const i = (cell(x) * bins + cell(y)) * bins + cell(z);
      return { worker: routes[i], cost: costs[i] };
    }
  });
}

function mod(n) { return ((n % BRAID_MODULUS) + BRAID_MODULUS) % BRAID_MODULUS; }
function modPow(base, exp) {
  let b = mod(base), e = exp, out = 1;
  while (e > 0) {
    if (e % 2 === 1) out = mod(out * b);
    b = mod(b * b);
    e = Math.floor(e / 2);
  }
  return out;
}
function matrixMultiply(a, b) {
  return [
    mod(a[0] * b[0] + a[1] * b[2]),
    mod(a[0] * b[1] + a[1] * b[3]),
    mod(a[2] * b[0] + a[3] * b[2]),
    mod(a[2] * b[1] + a[3] * b[3])
  ];
}
const IDENTITY = Object.freeze([1, 0, 0, 1]);
// Reduced Burau representation of B3. Unlike t=-1, t=2 retains distinct
// positive and negative generators; it is a representation, not a cycle oracle.
const SIGMA1 = Object.freeze([mod(-BURAU_T), 1, 0, 1]);
const SIGMA2 = Object.freeze([1, 0, BURAU_T, mod(-BURAU_T)]);
function inverse2(m) {
  const det = mod(m[0] * m[3] - m[1] * m[2]);
  const invDet = modPow(det, BRAID_MODULUS - 2);
  return [
    mod(m[3] * invDet), mod(-m[1] * invDet),
    mod(-m[2] * invDet), mod(m[0] * invDet)
  ];
}
const GENERATORS = Object.freeze({
  1: SIGMA1, 2: SIGMA2,
  '-1': Object.freeze(inverse2(SIGMA1)),
  '-2': Object.freeze(inverse2(SIGMA2))
});

class BraidTensorRegistry {
  constructor(capacity = 1024) {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1 << 20) {
      throw new RangeError('capacity must be 1..1048576');
    }
    this.capacity = capacity;
    this.matrices = new Int32Array(capacity * 4);
    this.matrices.set(IDENTITY);
    for (let i = 1; i < capacity; i++) this.matrices.set(IDENTITY, i * 4);
    this.exponentSum = new Int32Array(capacity);
    this.steps = new Uint32Array(capacity);
  }
  apply(dagId, generator) {
    if (!Number.isInteger(dagId) || dagId < 0 || dagId >= this.capacity) throw new RangeError('dagId out of range');
    const g = GENERATORS[generator];
    if (!g) throw new RangeError('generator must be -2, -1, 1, or 2');
    const o = dagId * 4;
    const next = matrixMultiply(Array.from(this.matrices.subarray(o, o + 4)), g);
    this.matrices.set(next, o);
    this.exponentSum[dagId] += generator > 0 ? 1 : -1;
    this.steps[dagId]++;
    return { trace: mod(next[0] + next[3]), exponentSum: this.exponentSum[dagId], steps: this.steps[dagId] };
  }
  snapshot(dagId) {
    if (!Number.isInteger(dagId) || dagId < 0 || dagId >= this.capacity) throw new RangeError('dagId out of range');
    const o = dagId * 4;
    return Array.from(this.matrices.subarray(o, o + 4));
  }
  static verifyRelations() {
    const s1s2s1 = matrixMultiply(matrixMultiply(SIGMA1, SIGMA2), SIGMA1);
    const s2s1s2 = matrixMultiply(matrixMultiply(SIGMA2, SIGMA1), SIGMA2);
    const s1s2 = matrixMultiply(SIGMA1, SIGMA2);
    const s2s1 = matrixMultiply(SIGMA2, SIGMA1);
    return {
      yangBaxter: s1s2s1.every((v, i) => v === s2s1s2[i]),
      nonCommutative: s1s2.some((v, i) => v !== s2s1[i]),
      inverseConsistent: [1, 2].every(g => {
        const p = matrixMultiply(GENERATORS[g], GENERATORS[-g]);
        return p.every((v, i) => v === IDENTITY[i]);
      })
    };
  }
}

// Kahn's algorithm is an explicit DAG validation step; braid invariants are
// never misrepresented as a proof of acyclicity.
function hasDependencyCycle(nodeCount, edges) {
  if (!Number.isInteger(nodeCount) || nodeCount < 0 || !Array.isArray(edges)) throw new TypeError('invalid graph');
  const indegree = new Uint32Array(nodeCount);
  const adjacency = Array.from({ length: nodeCount }, () => []);
  for (const [from, to] of edges) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= nodeCount || to >= nodeCount) {
      throw new RangeError('edge endpoint out of range');
    }
    adjacency[from].push(to);
    indegree[to]++;
  }
  const queue = [];
  for (let i = 0; i < nodeCount; i++) if (indegree[i] === 0) queue.push(i);
  let visited = 0;
  for (let head = 0; head < queue.length; head++) {
    const node = queue[head];
    visited++;
    for (const next of adjacency[node]) if (--indegree[next] === 0) queue.push(next);
  }
  return visited !== nodeCount;
}

function createSharedTaskLanes(capacity) {
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1 << 20) throw new RangeError('invalid capacity');
  const bytes = capacity * 3 * Float64Array.BYTES_PER_ELEMENT;
  const buffer = new SharedArrayBuffer(bytes);
  return Object.freeze({
    buffer,
    capacity,
    x: new Float64Array(buffer, 0, capacity),
    y: new Float64Array(buffer, capacity * 8, capacity),
    z: new Float64Array(buffer, capacity * 16, capacity)
  });
}

function evaluateAdmission(input, manifold, braidRegistry, task) {
  const decision = evaluatePolicy(input);
  // Topology and braid metadata cannot turn DENY/ABSTAIN into ALLOW.
  if (decision.decision !== DECISIONS.ALLOW) return { decision, route: null, braid: null };
  const route = manifold.route(task.x, task.y, task.z);
  const braid = braidRegistry.apply(task.dagId, task.generator);
  return { decision, route, braid };
}

// Reads coordinates directly from SharedArrayBuffer-backed typed lanes. The
// caller owns slot publication/identity; this function does not copy lane data.
function evaluateAdmissionFromLanes(input, manifold, braidRegistry, lanes, index, dagId, generator) {
  const decision = evaluatePolicy(input);
  if (decision.decision !== DECISIONS.ALLOW) return { decision, route: null, braid: null };
  if (!lanes || !Number.isInteger(index) || index < 0 || index >= lanes.capacity) throw new RangeError('lane index out of range');
  const route = manifold.route(lanes.x[index], lanes.y[index], lanes.z[index]);
  const braid = braidRegistry.apply(dagId, generator);
  return { decision, route, braid };
}

module.exports = {
  TAU, BRAID_MODULUS, gyroidField, routingCost, buildStaticManifold,
  BraidTensorRegistry, hasDependencyCycle, createSharedTaskLanes, evaluateAdmission, evaluateAdmissionFromLanes
};
