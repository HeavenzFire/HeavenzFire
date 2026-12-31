'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizePlan, createRun, readyNodes, startNode, finishNode,
  applyFeedback, replayRun, summarizeRun
} = require('./nonlinear-dag-prototype.cjs');

function plan(overrides = {}) {
  return normalizePlan({
    nodes: [
      { id: 'architect', dependsOn: [], estimatedTokens: 10 },
      { id: 'builder', dependsOn: ['architect'], estimatedTokens: 20 },
      { id: 'reviewer', dependsOn: ['builder'], estimatedTokens: 15 },
      { id: 'release', dependsOn: ['reviewer'], estimatedTokens: 5 }
    ],
    feedbackEdges: [{ from: 'reviewer', to: 'builder', maxIterations: 1 }],
    budget: { maxTasks: 8, maxTokens: 100, maxWallMs: 10000 },
    maxParallel: 1,
    ...overrides
  });
}

function executeOne(state, id, output = id) {
  startNode(state, id);
  finishNode(state, id, { actualTokens: state.nodes[id].estimatedTokens, durationMs: 10, outputHash: require('node:crypto').createHash('sha256').update(output).digest('hex') });
}

test('normalizes a DAG deterministically independent of input node order', () => {
  const a = plan();
  const b = plan({ nodes: [...plan().nodes].reverse() });
  assert.equal(a.planHash, b.planHash);
  assert.deepEqual(a.topologicalOrder, ['architect', 'builder', 'reviewer', 'release']);
});

test('rejects cycles in the dependency graph', () => {
  assert.throws(() => normalizePlan({
    nodes: [
      { id: 'a', dependsOn: ['b'], estimatedTokens: 1 },
      { id: 'b', dependsOn: ['a'], estimatedTokens: 1 }
    ],
    budget: { maxTasks: 2, maxTokens: 2, maxWallMs: 100 }
  }), /dag_cycle_detected/);
});

test('schedules only dependency-ready nodes and enforces maxParallel', () => {
  const state = createRun(plan({ maxParallel: 1 }));
  assert.deepEqual(readyNodes(state), ['architect']);
  startNode(state, 'architect');
  assert.throws(() => startNode(state, 'architect'), /node_not_ready/);
  assert.deepEqual(readyNodes(state), []);
  finishNode(state, 'architect', { actualTokens: 10, durationMs: 10 });
  assert.deepEqual(readyNodes(state), ['builder']);
});

test('parallel admission never exceeds the configured concurrency cap', () => {
  const state = createRun(normalizePlan({
    nodes: [
      { id: 'a', dependsOn: [], estimatedTokens: 1 },
      { id: 'b', dependsOn: [], estimatedTokens: 1 },
      { id: 'c', dependsOn: [], estimatedTokens: 1 }
    ],
    budget: { maxTasks: 3, maxTokens: 10, maxWallMs: 1000 },
    maxParallel: 2
  }));
  startNode(state, 'a');
  startNode(state, 'b');
  assert.throws(() => startNode(state, 'c'), /parallelism_cap_exceeded/);
  finishNode(state, 'a', { actualTokens: 1, durationMs: 1 });
  startNode(state, 'c');
  assert.equal(Object.values(state.nodes).filter(node => node.status === 'running').length, 2);
});

test('feedback requeues the target and its descendants with a bounded iteration count', () => {
  const state = createRun(plan());
  executeOne(state, 'architect');
  executeOne(state, 'builder');
  executeOne(state, 'reviewer');
  applyFeedback(state, { from: 'reviewer', to: 'builder', reason: 'review found a reproducible defect' });
  assert.deepEqual(readyNodes(state), ['builder']);
  assert.equal(state.nodes.reviewer.status, 'pending');
  assert.equal(state.nodes.release.status, 'pending');
  executeOne(state, 'builder', 'builder-v2');
  executeOne(state, 'reviewer', 'reviewer-v2');
  assert.throws(() => applyFeedback(state, { from: 'reviewer', to: 'builder', reason: 'second revision' }), /feedback_iteration_limit/);
});

test('plan is immutable and replay events are bound to its exact plan hash', () => {
  const p = plan();
  assert.equal(Object.isFrozen(p), true);
  assert.equal(Object.isFrozen(p.nodes), true);
  assert.equal(Object.isFrozen(p.nodes[0].dependsOn), true);
  const state = createRun(p);
  executeOne(state, 'architect');
  const alteredPlan = plan({ budget: { maxTasks: 9, maxTokens: 100, maxWallMs: 10000 } });
  assert.throws(() => replayRun(alteredPlan, state.events), /event_chain_invalid/);
});

test('event journal replays deterministically and detects tampering', () => {
  const state = createRun(plan());
  executeOne(state, 'architect');
  executeOne(state, 'builder');
  executeOne(state, 'reviewer');
  applyFeedback(state, { from: 'reviewer', to: 'builder', reason: 'review loop' });
  executeOne(state, 'builder', 'builder-v2');
  executeOne(state, 'reviewer', 'reviewer-v2');
  executeOne(state, 'release');
  const replayed = replayRun(state.plan, state.events);
  assert.deepEqual(summarizeRun(replayed), summarizeRun(state));
  const tampered = state.events.map(event => ({ ...event, payload: { ...event.payload } }));
  tampered[1].payload.actualTokens = 999;
  assert.throws(() => replayRun(state.plan, tampered), /event_chain_invalid/);
});

test('token reservation guard halts before a task can exceed the configured budget', () => {
  const state = createRun(plan({ budget: { maxTasks: 4, maxTokens: 15, maxWallMs: 1000 } }));
  startNode(state, 'architect');
  finishNode(state, 'architect', { actualTokens: 10, durationMs: 10 });
  assert.throws(() => startNode(state, 'builder'), /budget_guardrail_max_tokens_reservation_exceeded/);
  assert.equal(state.halted, true);
  assert.equal(readyNodes(state).length, 0);
});

test('task count budget includes feedback attempts rather than only unique nodes', () => {
  const state = createRun(plan({ budget: { maxTasks: 3, maxTokens: 100, maxWallMs: 1000 } }));
  executeOne(state, 'architect');
  executeOne(state, 'builder');
  executeOne(state, 'reviewer');
  applyFeedback(state, { from: 'reviewer', to: 'builder', reason: 'one retry' });
  assert.throws(() => startNode(state, 'builder'), /budget_guardrail_max_tasks_exceeded/);
});

test('unknown feedback edges and failed dependencies do not silently advance', () => {
  const state = createRun(plan());
  executeOne(state, 'architect');
  startNode(state, 'builder');
  finishNode(state, 'builder', { status: 'failed', actualTokens: 5, durationMs: 20 });
  assert.deepEqual(readyNodes(state), []);
  assert.throws(() => applyFeedback(state, { from: 'builder', to: 'architect', reason: 'not configured' }), /feedback_edge_not_admitted/);
});
