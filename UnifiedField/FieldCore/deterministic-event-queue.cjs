'use strict';

// Bounded event-driven queue. It never polls, starts workers, or executes payloads.
function createDeterministicEventQueue({ maxPending = 128 } = {}) {
  if (!Number.isInteger(maxPending) || maxPending < 1 || maxPending > 100000) throw new RangeError('maxPending must be 1..100000');
  const pending = new Map();
  const seen = new Map();

  function compare(a, b) {
    if (a.priority !== b.priority) return b.priority - a.priority;
    if (a.taskId < b.taskId) return -1;
    if (a.taskId > b.taskId) return 1;
    if (a.eventKey < b.eventKey) return -1;
    if (a.eventKey > b.eventKey) return 1;
    return 0;
  }

  function enqueue(task) {
    if (!task || typeof task !== 'object' || Array.isArray(task) ||
        typeof task.taskId !== 'string' || !task.taskId.trim() ||
        typeof task.eventKey !== 'string' || !task.eventKey.trim() ||
        typeof task.payloadDigest !== 'string' || !/^[a-f0-9]{64}$/i.test(task.payloadDigest) ||
        !Number.isSafeInteger(task.priority)) throw new TypeError('invalid_task_envelope');
    const prior = seen.get(task.eventKey);
    if (prior) {
      if (prior !== task.payloadDigest) throw new Error('event_key_reused_with_different_payload');
      return false;
    }
    if (seen.size >= maxPending) throw new Error('outstanding_queue_capacity_reached');
    const record = Object.freeze({ taskId: task.taskId, eventKey: task.eventKey, payloadDigest: task.payloadDigest.toLowerCase(), priority: task.priority });
    pending.set(record.eventKey, record);
    seen.set(record.eventKey, record.payloadDigest);
    return true;
  }

  function claim() {
    if (!pending.size) return null;
    const ordered = [...pending.values()].sort(compare);
    const next = ordered[0];
    pending.delete(next.eventKey);
    // The in-memory dedupe marker remains until acknowledge() is called.
    return Object.freeze({ taskId: next.taskId, eventKey: next.eventKey, payloadDigest: next.payloadDigest, priority: next.priority });
  }

  function acknowledge(eventKey) {
    return seen.delete(eventKey);
  }

  return Object.freeze({ enqueue, claim, acknowledge, get size() { return pending.size; }, get dedupeSize() { return seen.size; } });
}

module.exports = { createDeterministicEventQueue };
