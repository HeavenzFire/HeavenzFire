'use strict';
const crypto = require('node:crypto');
const TAU = Math.PI * 2;
const DEFAULT_ENDPOINT = 'http://127.0.0.1:11434';
function wrap01(value) { return ((value % 1) + 1) % 1; }
function torusDistance(a, b) {
  let sum = 0;
  for (const key of ['u', 'v', 'w']) {
    const raw = Math.abs(wrap01(a[key]) - wrap01(b[key]));
    const delta = Math.min(raw, 1 - raw);
    sum += delta * delta;
  }
  return Math.sqrt(sum);
}
// Fast path for already-normalized unit-torus points (task embeddings and topology nodes).
// Avoids repeated modulo/wrap operations without changing periodic-distance semantics.
function torusDistanceUnit(a, b) {
  let du = Math.abs(a.u - b.u), dv = Math.abs(a.v - b.v), dw = Math.abs(a.w - b.w);
  if (du > 0.5) du = 1 - du;
  if (dv > 0.5) dv = 1 - dv;
  if (dw > 0.5) dw = 1 - dw;
  return Math.sqrt(du * du + dv * dv + dw * dw);
}
function gyroidValue(point) {
  const x = TAU * wrap01(point.u), y = TAU * wrap01(point.v), z = TAU * wrap01(point.w);
  return Math.sin(x) * Math.cos(y) + Math.sin(y) * Math.cos(z) + Math.sin(z) * Math.cos(x);
}
function embedTask(task) {
  const digest = crypto.createHash('sha256').update(String(task)).digest();
  return { u: digest.readUInt32BE(0) / 0x100000000, v: digest.readUInt32BE(4) / 0x100000000, w: digest.readUInt32BE(8) / 0x100000000 };
}
function buildTopology(size = 16, neighbors = 4) {
  if (!Number.isInteger(size) || size < 2 || size > 64) throw new RangeError('topology_size_must_be_2_to_64');
  const divisions = 9, candidates = [];
  for (let i = 0; i < divisions; i++) for (let j = 0; j < divisions; j++) for (let k = 0; k < divisions; k++) {
    const point = { u: i / divisions, v: j / divisions, w: k / divisions };
    candidates.push({ point, residual: Math.abs(gyroidValue(point)) });
  }
  const selected = [], remaining = candidates.slice();
  while (selected.length < size) {
    let bestIndex = 0, bestScore = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const candidate = remaining[i];
      const spread = selected.length ? Math.min(...selected.map(item => torusDistance(candidate.point, item.point))) : 0.5;
      const score = candidate.residual * 0.7 - spread * 0.3;
      if (score < bestScore) { bestScore = score; bestIndex = i; }
    }
    selected.push(remaining.splice(bestIndex, 1)[0]);
  }
  const nodes = selected.map((item, index) => ({
    id: 'lane-' + String(index + 1).padStart(2, '0'), point: item.point,
    gyroidResidual: Number(item.residual.toFixed(8)), neighbors: []
  }));
  const k = Math.max(1, Math.min(neighbors, size - 1));
  for (const node of nodes) node.neighbors = nodes.filter(other => other.id !== node.id)
    .map(other => ({ id: other.id, distance: torusDistance(node.point, other.point) }))
    .sort((a, b) => a.distance - b.distance).slice(0, k).map(item => item.id);
  return nodes;
}
function shortestPath(nodes, startId, endId) {
  if (startId === endId) return [startId];
  const byId = new Map(nodes.map(node => [node.id, node]));
  const distances = new Map(nodes.map(node => [node.id, Infinity]));
  const previous = new Map(), pending = new Set(nodes.map(node => node.id));
  distances.set(startId, 0);
  while (pending.size) {
    let current = null, best = Infinity;
    for (const id of pending) if (distances.get(id) < best) { best = distances.get(id); current = id; }
    if (current === null || best === Infinity) break;
    pending.delete(current);
    if (current === endId) break;
    for (const neighborId of byId.get(current).neighbors) {
      if (!pending.has(neighborId)) continue;
      const next = best + torusDistance(byId.get(current).point, byId.get(neighborId).point);
      if (next < distances.get(neighborId)) { distances.set(neighborId, next); previous.set(neighborId, current); }
    }
  }
  if (!previous.has(endId)) return [startId, endId];
  const path = [endId]; let cursor = endId;
  while (cursor !== startId) { cursor = previous.get(cursor); if (!cursor) return [startId, endId]; path.push(cursor); }
  return path.reverse();
}
function createEngine(options = {}) {
  const endpoint = String(options.endpoint || DEFAULT_ENDPOINT).replace(/\/+$/, '');
  const model = String(options.model || process.env.GTIE_OLLAMA_MODEL || 'gemma3:1b');
  const nodes = buildTopology(options.topologySize || 16, options.neighbors || 4);
  const loads = new Map(nodes.map(node => [node.id, 0]));
  // Topology is immutable after construction: cache its all-pairs graph paths once.
  const graphPaths = new Map();
  for (const start of nodes) for (const end of nodes) {
    graphPaths.set(start.id + '>' + end.id, shortestPath(nodes, start.id, end.id));
  }
  function route(task, routeOptions = {}) {
    if (typeof task !== 'string' || !task.trim()) throw new TypeError('task_must_be_non_empty_string');
    const digest = crypto.createHash('sha256').update(task).digest();
    const embedding = { u: digest.readUInt32BE(0) / 0x100000000, v: digest.readUInt32BE(4) / 0x100000000, w: digest.readUInt32BE(8) / 0x100000000 };
    const taskHash = digest.toString('hex');
    const customLoadProvider = typeof routeOptions.loadProvider === 'function' ? routeOptions.loadProvider : null;
    let selectedNode = null, selectedLoad = 0, selectedDistance = 0, selectedScore = Infinity;
    let anchorNode = null, anchorDistance = Infinity;
    // One pass replaces two full-array sorts while preserving the original tie-breaks.
    for (const node of nodes) {
      const distance = torusDistanceUnit(embedding, node.point);
      const rawLoad = customLoadProvider ? customLoadProvider(node.id) : loads.get(node.id);
      const load = Math.max(0, Math.min(1, Number(rawLoad) || 0));
      const score = distance + 0.25 * node.gyroidResidual + 0.35 * load;
      if (score < selectedScore || (score === selectedScore && node.id.localeCompare(selectedNode.id) < 0)) {
        selectedNode = node; selectedLoad = load; selectedDistance = distance; selectedScore = score;
      }
      if (distance < anchorDistance || (distance === anchorDistance && node.id.localeCompare(anchorNode.id) < 0)) {
        anchorNode = node; anchorDistance = distance;
      }
    }
    return {
      algorithm: 'gtie-gyroid-torus-v1', taskHash,
      embedding, lane: selectedNode.id, score: Number(selectedScore.toFixed(8)),
      torusDistance: Number(selectedDistance.toFixed(8)), gyroidResidual: selectedNode.gyroidResidual,
      observedLoad: selectedLoad, graphPath: graphPaths.get(anchorNode.id + '>' + selectedNode.id).slice()
    };
  }
  async function infer(input = {}) {
    const prompt = typeof input.prompt === 'string' ? input.prompt : '';
    if (!prompt.trim()) throw new TypeError('prompt_must_be_non_empty_string');
    const decision = route(input.task || prompt, { loadProvider: input.loadProvider });
    const chosenModel = String(input.model || model);
    const controller = new AbortController();
    const timeoutMs = Math.max(1000, Math.min(Number(input.timeoutMs || 120000), 300000));
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(endpoint + '/api/chat', {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({
          model: chosenModel, stream: false, keep_alive: 0,
          messages: [...(input.system ? [{ role: 'system', content: String(input.system) }] : []), { role: 'user', content: prompt }],
          options: {
            num_ctx: Math.max(256, Math.min(Number(input.contextTokens || 1024), 2048)),
            num_batch: 32, num_predict: Math.max(1, Math.min(Number(input.maxTokens || 256), 512)),
            temperature: typeof input.temperature === 'number' ? input.temperature : 0.2
          }
        })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error('ollama_http_' + response.status + ':' + String(payload.error || 'provider_error'));
      const content = payload && payload.message && payload.message.content;
      if (typeof content !== 'string' || !content.trim()) throw new Error('ollama_empty_response');
      return {
        ok: true, provider: 'ollama-local', model: payload.model || chosenModel, lane: decision.lane,
        route: decision, response: content.trim(), durationMs: Number(payload.total_duration || 0) / 1e6,
        doneReason: payload.done_reason || null
      };
    } finally { clearTimeout(timer); }
  }
  return {
    name: 'HeavenzFire GTIE', version: '0.1.2', endpoint, model,
    topology: () => nodes.map(node => ({ ...node, point: { ...node.point }, neighbors: node.neighbors.slice() })),
    route, infer
  };
}
module.exports = { buildTopology, createEngine, embedTask, gyroidValue, shortestPath, torusDistance, torusDistanceUnit, wrap01 };
