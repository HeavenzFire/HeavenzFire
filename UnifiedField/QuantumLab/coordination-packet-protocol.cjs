'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const PACKET_SCHEMA = 'heavenzfire.packet.v1';
const EVENT_SCHEMA = 'heavenzfire.ledger-event.v1';
const JOURNAL_HEADER_SCHEMA = 'heavenzfire.ledger-header.v1';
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


function verifyJournalFile(filePath, expectedRunId) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    return { valid: false, eventCount: 0, events: [], reason: 'read_failed', message: String(error.message || error) };
  }
  if (!raw) return { valid: false, eventCount: 0, events: [], reason: 'missing_header' };
  if (!raw.endsWith('\n')) return { valid: false, eventCount: 0, events: [], reason: 'truncated_final_record' };
  const lines = raw.slice(0, -1).split('\n');
  let header;
  try {
    header = JSON.parse(lines.shift());
  } catch (error) {
    return { valid: false, eventCount: 0, events: [], reason: 'invalid_header_json' };
  }
  if (!header || header.schema !== JOURNAL_HEADER_SCHEMA || typeof header.run_id !== 'string' || typeof header.created_at !== 'string') {
    return { valid: false, eventCount: 0, events: [], reason: 'invalid_header' };
  }
  const headerPayload = { schema: header.schema, run_id: header.run_id, created_at: header.created_at };
  if (header.header_hash !== sha256(headerPayload)) return { valid: false, eventCount: 0, events: [], reason: 'header_hash_mismatch' };
  if (expectedRunId && header.run_id !== expectedRunId) return { valid: false, eventCount: 0, events: [], reason: 'run_id_mismatch' };
  const events = [];
  let previous = null;
  let priorSequence = null;
  for (let index = 0; index < lines.length; index += 1) {
    let event;
    try {
      event = JSON.parse(lines[index]);
    } catch (error) {
      return { valid: false, index, eventCount: events.length, events, reason: 'invalid_json' };
    }
    if (!event || event.schema !== EVENT_SCHEMA || !Number.isSafeInteger(event.sequence) || event.sequence < 1) {
      return { valid: false, index, eventCount: events.length, events, reason: 'invalid_event_envelope' };
    }
    if (event.run_id !== header.run_id) return { valid: false, index, eventCount: events.length, events, reason: 'run_id_mismatch' };
    if (priorSequence !== null && event.sequence !== priorSequence + 1) {
      return { valid: false, index, eventCount: events.length, events, reason: 'sequence_gap' };
    }
    if (event.previous_event_hash !== previous) {
      return { valid: false, index, eventCount: events.length, events, reason: 'previous_hash_mismatch' };
    }
    const payload = { ...event };
    delete payload.event_hash;
    if (event.event_hash !== sha256(payload)) {
      return { valid: false, index, eventCount: events.length, events, reason: 'event_hash_mismatch' };
    }
    events.push(deepFreeze(event));
    previous = event.event_hash;
    priorSequence = event.sequence;
  }
  return { valid: true, eventCount: events.length, events, headHash: previous, header, runId: header.run_id };
}

function createCoordinationLedger(options = {}) {
  const runId = options.runId;
  assertId(runId, 'runId');
  const now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
  const packets = new Map();
  const tasks = new Map();
  const events = [];
  const actorRoles = new Map();
  const journalPath = options.journalPath ? path.resolve(options.journalPath) : null;
  let journalFd = null;
  let journalLockFd = null;
  let journalLockAcquired = false;
  const journalLockPath = journalPath ? journalPath + '.lock' : null;
  let journalClosed = false;
  let journalFailed = false;
  let logicalTick = Number.isSafeInteger(options.initialTick) && options.initialTick >= 0 ? options.initialTick : 0;
  let previousEventHash = null;

  function replayEvent(event) {
    const actor = { role: event.actor, id: event.actor_id };
    if (!actor.id || !actor.role) fail('journal event has no actor identity');
    const priorRole = actorRoles.get(actor.id);
    if (priorRole && priorRole !== actor.role) fail('journal actor identity crosses trust roles');
    actorRoles.set(actor.id, actor.role);
    if (event.type === 'packet.accepted') {
      const packet = event.details && event.details.packet;
      validatePacket(packet);
      if (!verifyPacketHash(packet) || packet.run_id !== runId || packet.task_id !== event.task_id) fail('journal packet is invalid');
      if (actor.role !== 'generator' || actor.id !== packet.agent_id) fail('journal packet actor mismatch');
      if (event.sequence !== packet.logical_tick + 1) fail('journal packet logical tick does not precede its acceptance event');
      if (packets.has(packet.packet_id)) fail('journal contains duplicate packet ID');
      for (const dependency of packet.dependencies) {
        const dependencyTask = tasks.get(dependency);
        if (!dependencyTask || dependencyTask.status !== 'COMMITTED') fail('journal packet dependency was not committed');
      }
      const existingTask = tasks.get(packet.task_id);
      if (existingTask) {
        if (existingTask.status !== 'RECOVERY' || packet.attempt !== existingTask.attempt + 1 || packet.provenance.previous_packet !== existingTask.packetId) fail('journal retry packet is out of sequence');
      } else if (packet.attempt !== 1 || packet.provenance.previous_packet) {
        fail('journal first attempt must be 1 and cannot reference a previous packet');
      }
      packets.set(packet.packet_id, deepFreeze(packet));
      if (!existingTask) tasks.set(packet.task_id, {
        taskId: packet.task_id, packetId: packet.packet_id, attempt: packet.attempt,
        status: 'PROPOSED', verified: false, challengePassed: false, committed: false
      });
      return;
    }
    if (event.type !== 'task.transition') fail('journal contains an unknown event type');
    const task = tasks.get(event.task_id);
    const details = event.details || {};
    if (!task || details.from !== task.status || !(TRANSITIONS[task.status] || []).includes(details.to)) fail('journal state transition is invalid');
    if (ACTOR_FOR_STATE[details.to] !== actor.role) fail('journal transition actor is unauthorized');
    if (details.to === 'PROPOSED' && task.status === 'RECOVERY') {
      const packet = packets.get(details.packet_id);
      if (!packet || packet.task_id !== event.task_id || packet.attempt !== task.attempt + 1 || packet.agent_id !== actor.id) fail('journal retry transition is invalid');
      task.packetId = packet.packet_id;
      task.attempt = packet.attempt;
      task.verified = false;
      task.challengePassed = false;
    }
    task.status = details.to;
    if (details.to === 'VERIFIED') task.verified = true;
    if (details.to === 'CHALLENGE_PASSED') task.challengePassed = true;
    if (details.to === 'COMMITTED') {
      if (!task.verified || !task.challengePassed || details.evidence?.authorized !== true ||
          details.evidence?.budgetAvailable !== true || details.evidence?.unresolvedCriticalFindings !== 0) {
        fail('journal contains an invalid commit');
      }
      task.committed = true;
    }
    if (details.to === 'RECOVERY') task.committed = false;
  }

  if (journalPath) {
    fs.mkdirSync(path.dirname(journalPath), { recursive: true });
    try {
      journalLockFd = fs.openSync(journalLockPath, 'wx', 0o600);
      journalLockAcquired = true;
      fs.writeSync(journalLockFd, JSON.stringify({ run_id: runId, pid: process.pid, acquired_at: String(now()) }) + '\n', null, 'utf8');
      fs.fsyncSync(journalLockFd);
      if (options.resume === true) {
        const verified = verifyJournalFile(journalPath, runId);
        if (!verified.valid) fail('cannot resume invalid journal: ' + verified.reason);
        for (const event of verified.events) {
          replayEvent(event);
          events.push(event);
          logicalTick = event.sequence;
          previousEventHash = event.event_hash;
        }
      }
      journalFd = fs.openSync(journalPath, options.resume === true ? 'a' : 'wx', 0o600);
      if (journalFd === null || journalFd === undefined) fail('could not open journal');
      if (options.resume !== true) {
        const headerPayload = { schema: JOURNAL_HEADER_SCHEMA, run_id: runId, created_at: String(now()) };
        const header = { ...headerPayload, header_hash: sha256(headerPayload) };
        fs.writeSync(journalFd, JSON.stringify(header) + '\n', null, 'utf8');
        fs.fsyncSync(journalFd);
      }
    } catch (error) {
      if (journalFd !== null) {
        try { fs.closeSync(journalFd); } catch (_) {}
        journalFd = null;
      }
      if (journalLockFd !== null) {
        try { fs.closeSync(journalLockFd); } catch (_) {}
        journalLockFd = null;
      }
      if (journalLockAcquired) {
        try { fs.unlinkSync(journalLockPath); } catch (_) {}
        journalLockAcquired = false;
      }
      throw error;
    }
  }

  function ensureWritable() {
    if (journalClosed) fail('ledger is closed');
    if (journalFailed) fail('ledger journal previously failed; reopen and verify before continuing');
  }


  function registerActor(actor, expectedRole) {
    if (!actor || actor.role !== expectedRole || typeof actor.id !== 'string' || !actor.id.trim()) fail('actor must have role ' + expectedRole + ' and a non-empty id');
    const priorRole = actorRoles.get(actor.id);
    if (priorRole && priorRole !== actor.role) fail('actor identity cannot cross trust roles');
    actorRoles.set(actor.id, actor.role);
  }

  function appendEvent(type, taskId, actor, details = {}) {
    ensureWritable();
    const nextSequence = logicalTick + 1;
    const payload = {
      schema: EVENT_SCHEMA,
      sequence: nextSequence,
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
    if (journalFd !== null) {
      try {
        const bytes = Buffer.from(JSON.stringify(event) + '\n', 'utf8');
        let offset = 0;
        while (offset < bytes.length) {
          const written = fs.writeSync(journalFd, bytes, offset, bytes.length - offset);
          if (written <= 0) throw new Error('journal write made no forward progress');
          offset += written;
        }
        fs.fsyncSync(journalFd);
      } catch (error) {
        journalFailed = true;
        fail('durable journal append failed: ' + String(error.message || error));
      }
    }
    logicalTick = nextSequence;
    events.push(event);
    previousEventHash = event.event_hash;
    return event;
  }

  function recordPacket(packet, actor) {
    ensureWritable();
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
      packet,
      attempt: packet.attempt,
      dependencies: packet.dependencies.slice()
    });
    return tasks.get(packet.task_id);
  }

  function transition(taskId, nextState, actor, evidence = {}) {
    ensureWritable();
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
    const memory = verifyEvents(events);
    if (!memory.valid) return memory;
    if (journalPath) {
      const disk = verifyJournalFile(journalPath, runId);
      if (!disk.valid) return disk;
      if (disk.eventCount !== events.length || disk.headHash !== memory.headHash) {
        return { valid: false, reason: 'journal_memory_mismatch', eventCount: disk.eventCount };
      }
    }
    return { valid: true, eventCount: events.length, headHash: previousEventHash, durable: Boolean(journalPath) };
  }

  function close() {
    if (journalClosed) return;
    let closeError = null;
    if (journalFd !== null) {
      try { fs.fsyncSync(journalFd); } catch (error) { closeError = error; }
      try { fs.closeSync(journalFd); } catch (error) { closeError = closeError || error; }
      journalFd = null;
    }
    if (journalLockFd !== null) {
      try { fs.closeSync(journalLockFd); } catch (error) { closeError = closeError || error; }
      journalLockFd = null;
    }
    if (journalLockAcquired) {
      try { if (journalLockPath && fs.existsSync(journalLockPath)) fs.unlinkSync(journalLockPath); } catch (error) { closeError = closeError || error; }
      journalLockAcquired = false;
    }
    journalClosed = true;
    if (closeError) fail('ledger close failed: ' + String(closeError.message || closeError));
  }

  return Object.freeze({
    runId,
    recordPacket,
    transition,
    getTask,
    getEvents,
    verifyLedger,
    close,
    get logicalTick() { return logicalTick; }
  });
}


function verifyEvents(events) {
  let previous = null;
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    const payload = { ...event };
    delete payload.event_hash;
    if (index > 0 && event.sequence !== events[index - 1].sequence + 1) return { valid: false, index, reason: 'sequence_gap' };
    if (event.previous_event_hash !== previous) return { valid: false, index, reason: 'previous_hash_mismatch' };
    if (event.event_hash !== sha256(payload)) return { valid: false, index, reason: 'event_hash_mismatch' };
    previous = event.event_hash;
  }
  return { valid: true, eventCount: events.length, headHash: previous };
}

module.exports = {
  PACKET_SCHEMA,
  EVENT_SCHEMA,
  JOURNAL_HEADER_SCHEMA,
  STATES,
  TRANSITIONS,
  canonicalize,
  sha256,
  validatePacket,
  createCoordinationPacket,
  verifyPacketHash,
  verifyJournalFile,
  createCoordinationLedger
};
