'use strict';

const crypto = require('node:crypto');

const ZERO_HASH = '0'.repeat(64);
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const HASH = /^[a-f0-9]{64}$/;

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function integer(value, label, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new TypeError('invalid_' + label);
  return value;
}

function normalizePlan(input) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.nodes) || input.nodes.length < 1 || input.nodes.length > 256) {
    throw new TypeError('plan_nodes_required');
  }
  const ids = new Set();
  const nodes = input.nodes.map(node => {
    if (!node || typeof node !== 'object' || typeof node.id !== 'string' || !ID.test(node.id)) throw new TypeError('invalid_node_id');
    if (ids.has(node.id)) throw new TypeError('duplicate_node_id_' + node.id);
    ids.add(node.id);
    const dependsOn = Array.isArray(node.dependsOn) ? [...node.dependsOn] : [];
    if (dependsOn.some(id => typeof id !== 'string' || !ID.test(id)) || new Set(dependsOn).size !== dependsOn.length || dependsOn.includes(node.id)) {
      throw new TypeError('invalid_dependencies_' + node.id);
    }
    return {
      id: node.id,
      dependsOn: dependsOn.sort(),
      estimatedTokens: integer(node.estimatedTokens, 'estimated_tokens_' + node.id, 0, 1_000_000),
      kind: typeof node.kind === 'string' && node.kind.trim() ? node.kind.trim().slice(0, 64) : 'task'
    };
  }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const node of nodes) for (const dependency of node.dependsOn) if (!ids.has(dependency)) throw new TypeError('unknown_dependency_' + dependency);

  const indegree = new Map(nodes.map(node => [node.id, node.dependsOn.length]));
  const dependents = new Map(nodes.map(node => [node.id, []]));
  for (const node of nodes) for (const dependency of node.dependsOn) dependents.get(dependency).push(node.id);
  for (const list of dependents.values()) list.sort();
  const ready = nodes.filter(node => indegree.get(node.id) === 0).map(node => node.id).sort();
  const topologicalOrder = [];
  while (ready.length) {
    const id = ready.shift();
    topologicalOrder.push(id);
    for (const child of dependents.get(id)) {
      indegree.set(child, indegree.get(child) - 1);
      if (indegree.get(child) === 0) {
        ready.push(child);
        ready.sort();
      }
    }
  }
  if (topologicalOrder.length !== nodes.length) throw new TypeError('dag_cycle_detected');

  const feedbackEdges = (input.feedbackEdges || []).map(edge => {
    if (!edge || !ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to) throw new TypeError('invalid_feedback_edge');
    return { from: edge.from, to: edge.to, maxIterations: integer(edge.maxIterations, 'feedback_iterations', 1, 10) };
  }).sort((a, b) => {
    const left = a.from + '>' + a.to;
    const right = b.from + '>' + b.to;
    return left < right ? -1 : left > right ? 1 : 0;
  });
  const feedbackKeys = feedbackEdges.map(edge => edge.from + '>' + edge.to);
  if (new Set(feedbackKeys).size !== feedbackKeys.length) throw new TypeError('duplicate_feedback_edge');

  const budgetInput = input.budget || {};
  const budget = {
    maxTasks: integer(budgetInput.maxTasks, 'max_tasks', 1, 100_000),
    maxTokens: integer(budgetInput.maxTokens, 'max_tokens', 1, 100_000_000),
    maxWallMs: integer(budgetInput.maxWallMs, 'max_wall_ms', 1, 86_400_000)
  };
  const maxParallel = integer(input.maxParallel === undefined ? 1 : input.maxParallel, 'max_parallel', 1, 256);
  const planCore = { nodes, feedbackEdges, budget, maxParallel, topologicalOrder };
  const planHash = sha256(JSON.stringify(planCore));
  for (const node of nodes) { Object.freeze(node.dependsOn); Object.freeze(node); }
  for (const edge of feedbackEdges) Object.freeze(edge);
  Object.freeze(nodes);
  Object.freeze(feedbackEdges);
  Object.freeze(budget);
  Object.freeze(topologicalOrder);
  return Object.freeze({ ...planCore, planHash });
}

function descendants(plan, rootId) {
  const children = new Map(plan.nodes.map(node => [node.id, []]));
  for (const node of plan.nodes) for (const dependency of node.dependsOn) children.get(dependency).push(node.id);
  const found = new Set([rootId]);
  const queue = [rootId];
  while (queue.length) {
    const current = queue.shift();
    for (const child of children.get(current).sort()) if (!found.has(child)) {
      found.add(child);
      queue.push(child);
    }
  }
  return [...found].sort();
}

function eventHash(event) {
  return sha256(JSON.stringify({
    sequence: event.sequence,
    planHash: event.planHash,
    type: event.type,
    payload: event.payload,
    previousHash: event.previousHash
  }));
}

function applyEvent(state, event) {
  if (event.sequence !== state.events.length + 1 || event.planHash !== state.plan.planHash || event.previousHash !== state.headHash || event.hash !== eventHash(event)) {
    throw new Error('event_chain_invalid_at_' + event.sequence);
  }
  const payload = event.payload;
  if (event.type === 'task.started') {
    if (state.halted) throw new Error('replay_after_halt');
    const node = state.nodes[payload.nodeId];
    if (!node || node.status !== 'pending' || !state.plan.topologicalOrder.includes(payload.nodeId)) throw new Error('invalid_task_start');
    if (!node.dependsOn.every(id => state.nodes[id].status === 'completed')) throw new Error('dependency_not_complete');
    if (Object.values(state.nodes).filter(item => item.status === 'running').length >= state.plan.maxParallel) throw new Error('parallelism_cap_exceeded');
    if (payload.attempt !== node.attempts + 1 || payload.reservedTokens !== node.estimatedTokens) throw new Error('task_start_contract_mismatch');
    if (state.tasksStarted + 1 > state.plan.budget.maxTasks) throw new Error('task_budget_exceeded');
    if (state.usedTokens + state.reservedTokens + payload.reservedTokens > state.plan.budget.maxTokens) throw new Error('token_budget_reservation_exceeded');
    if (state.elapsedMs >= state.plan.budget.maxWallMs) throw new Error('wall_budget_exceeded');
    node.status = 'running';
    node.attempts += 1;
    node.reservedTokens = payload.reservedTokens;
    state.tasksStarted += 1;
    state.reservedTokens += payload.reservedTokens;
  } else if (event.type === 'task.finished') {
    const node = state.nodes[payload.nodeId];
    if (!node || node.status !== 'running') throw new Error('invalid_task_finish');
    if (!['completed', 'failed'].includes(payload.status)) throw new Error('invalid_task_status');
    integer(payload.actualTokens, 'actual_tokens', 0, 100_000_000);
    integer(payload.durationMs, 'duration_ms', 0, 86_400_000);
    if (payload.outputHash !== null && !HASH.test(payload.outputHash)) throw new Error('invalid_output_hash');
    state.reservedTokens -= node.reservedTokens;
    node.reservedTokens = 0;
    state.usedTokens += payload.actualTokens;
    state.elapsedMs += payload.durationMs;
    node.status = payload.status;
    node.outputHash = payload.outputHash;
    if (state.usedTokens > state.plan.budget.maxTokens) {
      state.halted = true;
      state.haltReason = 'actual_token_budget_exceeded';
    } else if (state.elapsedMs > state.plan.budget.maxWallMs) {
      state.halted = true;
      state.haltReason = 'wall_clock_budget_exceeded';
    }
  } else if (event.type === 'feedback.applied') {
    if (state.halted) throw new Error('feedback_after_halt');
    if (typeof payload.reason !== 'string' || !payload.reason.trim() || payload.reason.length > 500) throw new Error('invalid_feedback_reason');
    const key = payload.from + '>' + payload.to;
    const edge = state.plan.feedbackEdges.find(item => item.from === payload.from && item.to === payload.to);
    if (!edge || !['completed', 'failed'].includes(state.nodes[payload.from]?.status)) throw new Error('feedback_edge_not_admitted');
    const iteration = (state.feedbackCounts[key] || 0) + 1;
    if (iteration > edge.maxIterations || payload.iteration !== iteration) throw new Error('feedback_iteration_limit');
    const invalidated = descendants(state.plan, payload.to);
    if (JSON.stringify(invalidated) !== JSON.stringify(payload.invalidatedNodes)) throw new Error('feedback_invalidation_mismatch');
    if (invalidated.some(id => state.nodes[id].status === 'running')) throw new Error('feedback_target_running');
    for (const id of invalidated) {
      state.nodes[id].status = 'pending';
      state.nodes[id].outputHash = null;
    }
    state.feedbackCounts[key] = iteration;
  } else if (event.type === 'budget.halted') {
    if (state.halted) throw new Error('duplicate_budget_halt');
    state.halted = true;
    state.haltReason = payload.reason;
  } else {
    throw new Error('unknown_event_type_' + event.type);
  }
  state.events.push(event);
  state.headHash = event.hash;
  return state;
}

function appendEvent(state, type, payload) {
  const event = {
    sequence: state.events.length + 1,
    planHash: state.plan.planHash,
    type,
    payload,
    previousHash: state.headHash
  };
  event.hash = eventHash(event);
  applyEvent(state, event);
  return event;
}

function createRun(input) {
  const plan = normalizePlan(input);
  if (input && input.planHash && input.planHash !== plan.planHash) throw new Error('plan_hash_mismatch');
  const nodes = Object.create(null);
  for (const node of plan.nodes) nodes[node.id] = { ...node, status: 'pending', attempts: 0, reservedTokens: 0, outputHash: null };
  return {
    plan,
    nodes,
    tasksStarted: 0,
    usedTokens: 0,
    reservedTokens: 0,
    elapsedMs: 0,
    feedbackCounts: Object.create(null),
    events: [],
    headHash: ZERO_HASH,
    halted: false,
    haltReason: null
  };
}

function readyNodes(state) {
  if (state.halted) return [];
  return state.plan.topologicalOrder.filter(id =>
    state.nodes[id].status === 'pending' &&
    state.nodes[id].dependsOn.every(dependency => state.nodes[dependency].status === 'completed')
  );
}

function startNode(state, nodeId) {
  if (state.halted) throw new Error('run_halted_' + state.haltReason);
  const node = state.nodes[nodeId];
  if (!node || !readyNodes(state).includes(nodeId)) throw new Error('node_not_ready_' + nodeId);
  const running = Object.values(state.nodes).filter(item => item.status === 'running').length;
  if (running >= state.plan.maxParallel) throw new Error('parallelism_cap_exceeded');
  let reason = null;
  if (state.tasksStarted + 1 > state.plan.budget.maxTasks) reason = 'max_tasks_exceeded';
  else if (state.usedTokens + state.reservedTokens + node.estimatedTokens > state.plan.budget.maxTokens) reason = 'max_tokens_reservation_exceeded';
  else if (state.elapsedMs >= state.plan.budget.maxWallMs) reason = 'max_wall_ms_exceeded';
  if (reason) {
    appendEvent(state, 'budget.halted', { reason });
    throw new Error('budget_guardrail_' + reason);
  }
  return appendEvent(state, 'task.started', {
    nodeId,
    attempt: node.attempts + 1,
    reservedTokens: node.estimatedTokens
  });
}

function finishNode(state, nodeId, result = {}) {
  const node = state.nodes[nodeId];
  if (!node || node.status !== 'running') throw new Error('node_not_running_' + nodeId);
  const status = result.status || 'completed';
  const actualTokens = integer(result.actualTokens, 'actual_tokens', 0, 100_000_000);
  const durationMs = integer(result.durationMs, 'duration_ms', 0, 86_400_000);
  const outputHash = result.outputHash === undefined ? null : result.outputHash;
  if (outputHash !== null && !HASH.test(outputHash)) throw new TypeError('invalid_output_hash');
  return appendEvent(state, 'task.finished', { nodeId, status, actualTokens, durationMs, outputHash });
}

function applyFeedback(state, { from, to, reason }) {
  if (typeof reason !== 'string' || !reason.trim() || reason.length > 500) throw new TypeError('feedback_reason_required');
  const key = from + '>' + to;
  const edge = state.plan.feedbackEdges.find(item => item.from === from && item.to === to);
  if (!edge) throw new Error('feedback_edge_not_admitted');
  const iteration = (state.feedbackCounts[key] || 0) + 1;
  if (iteration > edge.maxIterations) throw new Error('feedback_iteration_limit');
  const invalidatedNodes = descendants(state.plan, to);
  return appendEvent(state, 'feedback.applied', { from, to, iteration, reason: reason.trim(), invalidatedNodes });
}

function replayRun(input, events) {
  const state = createRun(input);
  if (!Array.isArray(events)) throw new TypeError('events_array_required');
  for (const event of events) applyEvent(state, event);
  return state;
}

function summarizeRun(state) {
  return {
    planHash: state.plan.planHash,
    tasksStarted: state.tasksStarted,
    completedNodes: Object.values(state.nodes).filter(node => node.status === 'completed').map(node => node.id).sort(),
    failedNodes: Object.values(state.nodes).filter(node => node.status === 'failed').map(node => node.id).sort(),
    pendingNodes: Object.values(state.nodes).filter(node => node.status === 'pending').map(node => node.id).sort(),
    usedTokens: state.usedTokens,
    reservedTokens: state.reservedTokens,
    elapsedMs: state.elapsedMs,
    feedbackCounts: { ...state.feedbackCounts },
    halted: state.halted,
    haltReason: state.haltReason,
    headHash: state.headHash
  };
}

module.exports = { normalizePlan, createRun, readyNodes, startNode, finishNode, applyFeedback, replayRun, summarizeRun };
