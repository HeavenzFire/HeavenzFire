'use strict';

// Deterministic orchestration primitives. These are for scheduling/replay,
// never for authentication secrets, signing keys, or lease capability tokens.
const crypto = require('node:crypto');

const RNG_ALGORITHM = 'xoshiro128**-sha256-seed-v1';
const SEED_DOMAIN = 'heavenzfire/orchestrator-seed/v1\0';
const SEED_RE = /^(0|[1-9][0-9]*)$/;
const MAX_U32 = 0xffffffff;

function validateSeed(seed) {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > MAX_U32) {
    throw new RangeError('seed_must_be_unsigned_32_bit_integer');
  }
  return seed;
}

function seedWords(seed) {
  validateSeed(seed);
  const bytes = crypto.createHash('sha256')
    .update(SEED_DOMAIN + String(seed), 'utf8').digest();
  const words = [0, 1, 2, 3].map(i => bytes.readUInt32LE(i * 4));
  if (words.every(word => word === 0)) throw new Error('rng_zero_state');
  return words;
}

function rotl(value, shift) {
  return ((value << shift) | (value >>> (32 - shift))) >>> 0;
}

function createDeterministicRng(seed) {
  const state = seedWords(seed);
  function nextUint32() {
    const result = Math.imul(rotl(Math.imul(state[1], 5) >>> 0, 7), 9) >>> 0;
    const t = (state[1] << 9) >>> 0;
    state[2] ^= state[0];
    state[3] ^= state[1];
    state[1] ^= state[2];
    state[0] ^= state[3];
    state[2] ^= t;
    state[3] = rotl(state[3], 11);
    return result;
  }
  function nextInt(maxExclusive) {
    if (!Number.isSafeInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > 0x100000000) {
      throw new RangeError('rng_bound_must_be_1_to_2_pow_32');
    }
    const range = 0x100000000;
    const limit = Math.floor(range / maxExclusive) * maxExclusive;
    let value;
    do { value = nextUint32(); } while (value >= limit);
    return value % maxExclusive;
  }
  return Object.freeze({ algorithm: RNG_ALGORITHM, seed, nextUint32, nextInt });
}

function createSeedRegistry() {
  const seedOwners = new Map();
  const runSeeds = new Map();
  function reserve(runId, seed) {
    if (typeof runId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(runId)) {
      throw new TypeError('run_id_invalid');
    }
    validateSeed(seed);
    const fingerprint = crypto.createHash('sha256')
      .update(SEED_DOMAIN + String(seed), 'utf8').digest('hex');
    const previousRun = seedOwners.get(fingerprint);
    if (previousRun && previousRun !== runId) throw new Error('seed_reuse_detected');
    const previousSeed = runSeeds.get(runId);
    if (previousSeed !== undefined && previousSeed !== seed) throw new Error('run_seed_conflict');
    seedOwners.set(fingerprint, runId);
    runSeeds.set(runId, seed);
    return Object.freeze({ runId, seed, seedFingerprint: fingerprint, algorithm: RNG_ALGORITHM });
  }
  return Object.freeze({ reserve });
}

function createLogicalClock(startTick = 0) {
  if (!Number.isSafeInteger(startTick) || startTick < 0) throw new RangeError('logical_clock_start_invalid');
  let tick = startTick;
  return Object.freeze({
    now: () => tick,
    advance(delta = 1) {
      if (!Number.isSafeInteger(delta) || delta < 1) throw new RangeError('logical_clock_delta_invalid');
      if (tick > Number.MAX_SAFE_INTEGER - delta) throw new RangeError('logical_clock_overflow');
      tick += delta;
      return tick;
    },
    advanceTo(nextTick) {
      if (!Number.isSafeInteger(nextTick) || nextTick < tick) throw new RangeError('logical_clock_cannot_move_backwards');
      tick = nextTick;
      return tick;
    }
  });
}

function createDeterministicScheduler({ runId, seed, clock = createLogicalClock(), leaseTicks = 10 } = {}) {
  if (typeof runId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(runId)) throw new TypeError('run_id_invalid');
  validateSeed(seed);
  if (!clock || typeof clock.now !== 'function') throw new TypeError('logical_clock_required');
  if (!Number.isSafeInteger(leaseTicks) || leaseTicks < 1 || leaseTicks > 0x7fffffff) throw new RangeError('lease_ticks_invalid');
  const rng = createDeterministicRng(seed);
  const workers = new Map();
  const tasks = new Map();
  const events = [];
  let orderedQueue = [], queueDirty = true, queueIndex = 0;
  function record(type, data) {
    events.push(Object.freeze({ seq: events.length + 1, tick: clock.now(), type, ...data }));
  }
  function registerWorker(workerId) {
    if (typeof workerId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(workerId)) throw new TypeError('worker_id_invalid');
    if (workers.has(workerId)) throw new Error('worker_duplicate');
    workers.set(workerId, { workerId, taskId: null });
    record('worker_registered', { workerId });
  }
  function enqueueTask({ taskId, priority = 0, payloadSha256 = '0'.repeat(64) } = {}) {
    if (typeof taskId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(taskId)) throw new TypeError('task_id_invalid');
    if (tasks.has(taskId)) throw new Error('task_duplicate');
    if (!Number.isSafeInteger(priority) || priority < -1000000 || priority > 1000000) throw new RangeError('task_priority_invalid');
    if (typeof payloadSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(payloadSha256)) throw new TypeError('payload_sha256_invalid');
    tasks.set(taskId, { taskId, priority, payloadSha256, enqueuedAt: clock.now(), tieBreak: rng.nextUint32(), status: 'queued', attempt: 0, workerId: null, expiresAt: null });
    queueDirty = true;
    record('task_enqueued', { taskId, priority, payloadSha256 });
  }
  function claim(workerId, duration = leaseTicks) {
    const worker = workers.get(workerId);
    if (!worker) throw new Error('worker_not_registered');
    if (worker.taskId) return null;
    if (!Number.isSafeInteger(duration) || duration < 1 || duration > 0x7fffffff) throw new RangeError('lease_ticks_invalid');
    if (queueDirty) {
      orderedQueue = [...tasks.values()].sort((a, b) =>
        b.priority - a.priority || a.enqueuedAt - b.enqueuedAt ||
        a.tieBreak - b.tieBreak || (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0));
      queueIndex = 0;
      queueDirty = false;
    }
    while (queueIndex < orderedQueue.length && orderedQueue[queueIndex].status !== 'queued') queueIndex++;
    const task = orderedQueue[queueIndex++];
    if (!task) return null;
    task.status = 'leased'; task.workerId = workerId; task.attempt += 1;
    task.expiresAt = clock.now() + duration; worker.taskId = task.taskId;
    record('lease_claimed', { taskId: task.taskId, workerId, attempt: task.attempt, expiresAt: task.expiresAt });
    return Object.freeze({ taskId: task.taskId, workerId, attempt: task.attempt, expiresAt: task.expiresAt });
  }
  function heartbeat(workerId, taskId, duration = leaseTicks) {
    const task = tasks.get(taskId);
    if (!task || task.status !== 'leased' || task.workerId !== workerId || task.expiresAt <= clock.now()) throw new Error('lease_invalid_or_expired');
    if (!Number.isSafeInteger(duration) || duration < 1 || duration > 0x7fffffff) throw new RangeError('lease_ticks_invalid');
    task.expiresAt = clock.now() + duration;
    record('lease_heartbeat', { taskId, workerId, expiresAt: task.expiresAt });
    return task.expiresAt;
  }
  function complete(workerId, taskId) {
    const task = tasks.get(taskId);
    if (!task || task.status !== 'leased' || task.workerId !== workerId || task.expiresAt <= clock.now()) throw new Error('lease_invalid_or_expired');
    task.status = 'completed'; task.workerId = null; task.expiresAt = null;
    const worker = workers.get(workerId); worker.taskId = null;
    record('task_completed', { taskId, workerId });
  }
  function expireLeases() {
    const expired = [...tasks.values()].filter(t => t.status === 'leased' && t.expiresAt <= clock.now())
      .sort((a, b) => a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0);
    for (const task of expired) {
      const worker = workers.get(task.workerId);
      if (worker) worker.taskId = null;
      const workerId = task.workerId;
      task.status = 'queued'; task.workerId = null; task.expiresAt = null;
      record('lease_expired', { taskId: task.taskId, workerId, nextStatus: 'queued' });
    }
    if (expired.length) queueIndex = 0; // Revisit newly queued tasks in the stable order.
    return expired.length;
  }
  function trace() {
    return JSON.stringify({ schema: 'heavenzfire.orchestrator-trace.v1', runId, seed, rngAlgorithm: RNG_ALGORITHM, events });
  }
  function snapshot() {
    return Object.freeze({
      tick: clock.now(),
      workers: [...workers.values()].map(w => ({ workerId: w.workerId, taskId: w.taskId })).sort((a,b) => a.workerId < b.workerId ? -1 : a.workerId > b.workerId ? 1 : 0),
      tasks: [...tasks.values()].map(t => ({ taskId: t.taskId, status: t.status, workerId: t.workerId, attempt: t.attempt, expiresAt: t.expiresAt })).sort((a,b) => a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0)
    });
  }
  return Object.freeze({ registerWorker, enqueueTask, claim, heartbeat, complete, expireLeases, trace, snapshot, clock, runId, seed, rngAlgorithm: RNG_ALGORITHM });
}

module.exports = {
  RNG_ALGORITHM, validateSeed, createDeterministicRng, createSeedRegistry,
  createLogicalClock, createDeterministicScheduler
};
