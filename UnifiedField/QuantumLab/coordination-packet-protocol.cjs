'use strict';

const crypto = require('node:crypto');

const PACKET_SCHEMA = 'heavenzfire.packet.v1';
const EVENT_SCHEMA = 'heavenzfire.ledger-event.v1';
const HASH_RE = /^sha256:[a-f0-9]{64}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const STATES = Object.freeze([
  'PROPOSED', 'VERIFYING', 'VERIFIED', 'REJECTED',
  'CHALLENGING', 'CHALLENGE_PASSED', 'COMMITTED', 'RECOVERY'
]);
const TRANSITIONS = Object.freeze({
  PROPOSED: Object.freeze(['VERIFYING', 'RECOVERY']),
  VERIFYING: Object.freeze(['VERIFIED', 'REJECTED', 'RECOVERY']),
  VERIFIED: Object.freeze(['CHALLENGING', 'RECOVERY']),
  REJECTED: Object.freeze(['RECOVERY']),
  CHALLENGING: Object.freeze(['CHALLENGE_PASSED', 'REJECTED', 'RECOVERY']),
  CHALLENGE_PASSED: Object.freeze(['COMMITTED', 'RECOVERY']),
  RECOVERY: Object.freeze(['PROPOSED'])
});
const ACTOR_FOR_STATE = Object.freeze({
  VERIFYING: 'verifier',
  VERIFIED: 'verifier',
  REJECTED: 'verifier',
  CHALLENGING: 'adversary',
  CHALLENGE_PASSED: 'adversary',
  COMMITTED: 'coordinator',
  RECOVERY: 'recovery',
  PROPOSED: 'generator'
});

function fail(message) {
  throw new TypeError(message);
}

function canonicalize(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail('canonical JSON rejects non-finite numbers');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return '[' + value.map((item, index) => {
    if (item === undefined) fail('canonical JSON rejects undefined array values at index ' + index);
    return canonicalize(item);
  }).join(',') + ']';
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
    fail('canonical JSON accepts only JSON primitives, arrays, and plain objects');
  }
  const keys = Object.keys(value).sort();
  return '{' + keys.map(key => {
    if (value[key] === undefined) fail('canonical JSON rejects undefined at key ' + key);
    return JSON.stringify(key) + ':' + canonicalize(value[key]);
  }).join(',') + '}';
}

function sha256(value) {
  return 'sha256:' + crypto.createHash('sha256').update(
    typeof value === 'string' ? value : canonicalize(value), 'utf8'
  ).digest('hex');
}

function assertId(value, field) {
  if (typeof value !== 'string' || !ID_RE.test(value)) fail(field + ' must be a 1-128 character identifier');
}

function assertHash(value, field) {
  if (typeof value !== 'string' || !HASH_RE.test(value)) fail(field + ' must be sha256:<64 lowercase hex characters>');
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

function packetPayload(input) {
  const payload = cloneJson(input);
  delete payload.packet_hash;
  return payload;
}

function validatePacket(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('packet must be an object');
  if (input.schema !== PACKET_SCHEMA) fail('unsupported packet schema');
  for (const field of ['task_id', 'packet_id', 'agent_id', 'run_id']) assertId(input[field], field);
  if (!Number.isSafeInteger(input.logical_tick) || input.logical_tick < 0) fail('logical_tick must be a non-negative safe integer');
  if (!['PLAN', 'PROPOSE', 'VERIFY', 'CHALLENGE', 'COMMIT', 'RECOVER'].includes(input.phase)) fail('phase is invalid');
  if (input.phase !== 'PROPOSE') fail('only PROPOSE packets may be submitted by generators');
  if (input.status !== 'PROPOSED') fail('new packets must have PROPOSED status');
  if (typeof input.intent !== 'string' || !input.intent.trim() || input.intent.length > 2000) fail('intent must be a non-empty string up to 2000 characters');
  if (!Array.isArray(input.input_hashes) || input.input_hashes.length > 64) fail('input_hashes must be an array of at most 64 hashes');
  input.input_hashes.forEach((hash, index) => assertHash(hash, 'input_hashes[' + index + ']'));
  assertHash(input.output_hash, 'output_hash');
  if (!Array.isArray(input.dependencies) || input.dependencies.length > 64) fail('dependencies must be an array of at most 64 task IDs');
  const dependencies = new Set();
  input.dependencies.forEach((id, index) => {
    assertId(id, 'dependencies[' + index + ']');
    if (dependencies.has(id)) fail('duplicate dependency: ' + id);
    if (id === input.task_id) fail('task cannot depend on itself');
    dependencies.add(id);
  });
  if (!input.budget || typeof input.budget !== 'object' || Array.isArray(input.budget)) fail('budget is required');
  for (const key of ['tokens', 'time_ms', 'retries']) {
    if (!Number.isSafeInteger(input.budget[key]) || input.budget[key] < 0) fail('budget.' + key + ' must be a non-negative safe integer');
  }
  if (!input.provenance || typeof input.provenance !== 'object' || Array.isArray(input.provenance)) fail('provenance is required');
  if (typeof input.provenance.model !== 'string' || !input.provenance.model.trim() || input.provenance.model.length > 200) fail('provenance.model is required');
  if (typeof input.provenance.prompt_version !== 'string' || !input.provenance.prompt_version.trim() || input.provenance.prompt_version.length > 80) fail('provenance.prompt_version is required');
  if (input.provenance.previous_packet !== null && input.provenance.previous_packet !== undefined) assertId(input.provenance.previous_packet, 'provenance.previous_packet');
  if (!Number.isSafeInteger(input.attempt) || input.attempt < 1) fail('attempt must be a positive safe integer');
  if (input.packet_hash !== undefined) assertHash(input.packet_hash, 'packet_hash');
  return true;
}

function createCoordinationPacket(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('packet input must be an object');
  const payload = packetPayload(input);
  if (payload.schema === undefined) payload.schema = PACKET_SCHEMA;
  validatePacket(payload);
  const packet = { ...payload, packet_hash: sha256(payload) };
  return deepFreeze(packet);
}

function verifyPacketHash(packet) {
  validatePacket(packet);
  return packet.packet_hash === sha256(packetPayload(packet));
}

function createCoordinationLedger(options = {}) {
  const runId = options.runId;
  assertId(runId, 'runId');
  const now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
  const packets = new Map();
  const tasks = new Map();
  const events = [];
  const actorRoles = new Map();
  let logicalTick = Number.isSafeInteger(options.initialTick) && options.initialTick >= 0 ? options.initialTick : 0;
  let previousEventHash = null;

  function registerActor(actor, expectedRole) {
    if (!actor || actor.role !== expectedRole || typeof actor.id !== 'string' || !actor.id.trim()) fail('actor must have role ' + expectedRole + ' and a non-empty id');
    const priorRole = actorRoles.get(actor.id);
    if (priorRole && priorRole !== actor.role) fail('actor identity cannot cross trust roles');
    actorRoles.set(actor.id, actor.role);
  }

  function appendEvent(type, taskId, actor, details = {}) {
    logicalTick += 1;
    const payload = {
      schema: EVENT_SCHEMA,
      sequence: logicalTick,
      run_id: runId,
      task_id: taskId,
      type,
      actor: actor.role,
      actor_id: actor.id,
      occurred_at: String(now()),
      details: cloneJson(details),
      previous_event_hash: previousEventHash
    };
    const event = deepFreeze({ ...payload, event_hash: sha256(payload) });
    events.push(event);
    previousEventHash = event.event_hash;
    return event;
  }

  function recordPacket(packet, actor) {
    validatePacket(packet);
    if (!verifyPacketHash(packet)) fail('packet hash mismatch');
    if (packet.run_id !== runId) fail('packet run_id does not match ledger run');
    if (!actor || actor.role !== 'generator' || actor.id !== packet.agent_id) fail('only the packet-owning generator may submit a proposal');
    registerActor(actor, 'generator');
    if (packets.has(packet.packet_id)) fail('duplicate packet_id: ' + packet.packet_id);
    if (packet.logical_tick <= logicalTick) fail('stale logical_tick');
    for (const dependency of packet.dependencies) {
      const state = tasks.get(dependency);
      if (!state || state.status !== 'COMMITTED') fail('dependency is not committed: ' + dependency);
    }
    if (packet.provenance.previous_packet && !packets.has(packet.provenance.previous_packet)) fail('previous_packet is unknown');
    const existingTask = tasks.get(packet.task_id);
    if (existingTask) {
      if (existingTask.status !== 'RECOVERY') fail('task already has an active or terminal attempt');
      if (packet.attempt !== existingTask.attempt + 1) fail('retry attempt must increment by exactly one');
      if (packet.provenance.previous_packet !== existingTask.packetId) fail('retry must reference the immediately previous packet');
    } else if (packet.attempt !== 1) {
      fail('first task attempt must be 1');
    }
    packets.set(packet.packet_id, packet);
    if (!existingTask) tasks.set(packet.task_id, {
      taskId: packet.task_id,
      packetId: packet.packet_id,
      attempt: packet.attempt,
      status: 'PROPOSED',
      verified: false,
      challengePassed: false,
      committed: false
    });
    if (packet.logical_tick > logicalTick) logicalTick = packet.logical_tick;
    appendEvent('packet.accepted', packet.task_id, actor, {
      packet_id: packet.packet_id,
      packet_hash: packet.packet_hash,
      attempt: packet.attempt,
      dependencies: packet.dependencies.slice()
    });
    return tasks.get(packet.task_id);
  }

  function transition(taskId, nextState, actor, evidence = {}) {
    assertId(taskId, 'taskId');
    const task = tasks.get(taskId);
    if (!task) fail('unknown task: ' + taskId);
    if (!STATES.includes(nextState)) fail('unknown state: ' + nextState);
    if (!actor || typeof actor.role !== 'string' || typeof actor.id !== 'string') fail('actor role and id are required');
    if (ACTOR_FOR_STATE[nextState] !== actor.role) fail('actor role cannot perform transition to ' + nextState);
    registerActor(actor, ACTOR_FOR_STATE[nextState]);
    if (!(TRANSITIONS[task.status] || []).includes(nextState)) fail('illegal state transition: ' + task.status + ' -> ' + nextState);
    if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) fail('transition evidence must be an object');
    if (nextState === 'VERIFIED' || nextState === 'CHALLENGE_PASSED' || nextState === 'COMMITTED' || nextState === 'REJECTED') {
      if (typeof evidence.reference !== 'string' || !evidence.reference.trim()) fail(nextState + ' requires an evidence reference');
      if (evidence.reference.length > 500) fail('evidence reference is too long');
    }
    if (nextState === 'RECOVERY' && (typeof evidence.reason !== 'string' || !evidence.reason.trim() || evidence.reason.length > 500)) fail('RECOVERY requires a bounded reason');
    if (nextState === 'COMMITTED') {
      if (!task.verified || !task.challengePassed) fail('commit requires independent verification and adversarial challenge pass');
      if (evidence.authorized !== true) fail('commit requires explicit coordinator authorization');
      if (evidence.unresolvedCriticalFindings !== 0) fail('commit blocked by unresolved critical findings');
      if (evidence.budgetAvailable !== true) fail('commit requires available budget');
    }
    const previousState = task.status;
    if (nextState === 'PROPOSED' && previousState === 'RECOVERY') {
      const packet = packets.get(evidence.packet_id);
      if (!packet || packet.packet_id === task.packetId || packet.task_id !== taskId || packet.attempt !== task.attempt + 1 || packet.agent_id !== actor.id) fail('recovery requires the next valid packet attempt from its owning generator');
      task.packetId = packet.packet_id;
      task.attempt = packet.attempt;
      task.verified = false;
      task.challengePassed = false;
    }
    task.status = nextState;
    if (nextState === 'VERIFIED') task.verified = true;
    if (nextState === 'CHALLENGE_PASSED') task.challengePassed = true;
    if (nextState === 'COMMITTED') task.committed = true;
    if (nextState === 'RECOVERY') task.committed = false;
    const event = appendEvent('task.transition', taskId, actor, {
      from: previousState,
      to: nextState,
      packet_id: task.packetId,
      attempt: task.attempt,
      evidence
    });
    return { task: { ...task }, event };
  }

  function getTask(taskId) {
    const task = tasks.get(taskId);
    return task ? { ...task } : null;
  }

  function getEvents() {
    return events.slice();
  }

  function verifyLedger() {
    let previous = null;
    for (let index = 0; index < events.length; index += 1) {
      const event = events[index];
      const payload = { ...event };
      delete payload.event_hash;
      if (event.sequence !== index + (events.length ? events[0].sequence : 1)) return { valid: false, index, reason: 'sequence_gap' };
      if (event.previous_event_hash !== previous) return { valid: false, index, reason: 'previous_hash_mismatch' };
      if (event.event_hash !== sha256(payload)) return { valid: false, index, reason: 'event_hash_mismatch' };
      previous = event.event_hash;
    }
    return { valid: true, eventCount: events.length, headHash: previous };
  }

  return Object.freeze({
    runId,
    recordPacket,
    transition,
    getTask,
    getEvents,
    verifyLedger,
    get logicalTick() { return logicalTick; }
  });
}

module.exports = {
  PACKET_SCHEMA,
  EVENT_SCHEMA,
  STATES,
  TRANSITIONS,
  canonicalize,
  sha256,
  validatePacket,
  createCoordinationPacket,
  verifyPacketHash,
  createCoordinationLedger
};
