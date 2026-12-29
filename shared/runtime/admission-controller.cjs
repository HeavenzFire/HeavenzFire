'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PRIORITIES = Object.freeze(['CRITICAL', 'HIGH', 'NORMAL', 'LOW']);
const WEIGHTS = Object.freeze({ CRITICAL: 8, HIGH: 4, NORMAL: 2, LOW: 1 });
const MAX_QUEUE = 10000;
const ZERO_HASH = '0'.repeat(64);

function integer(value, name, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(name + '_out_of_range');
  return value;
}
function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
function sha(value) { return crypto.createHash('sha256').update(value).digest('hex'); }

function createAdmissionController(options = {}) {
  const clock = options.clock || (() => Date.now());
  if (typeof clock !== 'function') throw new TypeError('clock_must_be_function');
  const maxConcurrent = integer(options.maxConcurrent ?? 4, 'max_concurrent', 1, 4096);
  const maxQueue = integer(options.maxQueue ?? 1024, 'max_queue', 1, MAX_QUEUE);
  const agingMs = integer(options.agingMs ?? 5000, 'aging_ms', 1, 3600000);
  const retryAfterSeconds = integer(options.retryAfterSeconds ?? 2, 'retry_after_seconds', 1, 3600);
  const bucketCapacity = integer(options.bucketCapacity ?? 100, 'bucket_capacity', 1, 10000000);
  const refillPerSecond = integer(options.refillPerSecond ?? 100, 'refill_per_second', 1, 10000000);
  const serviceLimits = Object.freeze({ ...(options.serviceLimits || {}) });
  const dotLimits = Object.freeze({ ...(options.dotLimits || {}) });
  const quotaLimits = Object.freeze({ ...(options.quotaLimits || {}) });
  const queues = Object.fromEntries(PRIORITIES.map(p => [p, []]));
  const activeByService = new Map(), activeByDot = new Map(), buckets = new Map(), quotaUsed = new Map();
  let active = 0, sequence = 0, virtualTime = 0, lastGranted = null;
  let admitted = 0, shed = 0, queued = 0, completed = 0, waitSamples = [];
  let chainHash = ZERO_HASH, eventSeq = 0;
  const journalPath = options.journalPath ? path.resolve(options.journalPath) : null;
  if (journalPath) fs.mkdirSync(path.dirname(journalPath), { recursive: true });

  function append(type, payload) {
    const unsigned = { schema: 'heavenzfire.admission-event.v1', seq: ++eventSeq, type, payload, previousHash: chainHash };
    const event = { ...unsigned, eventHash: sha(canonical(unsigned)) };
    const line = JSON.stringify(event) + '\n';
    if (journalPath) {
      const fd = fs.openSync(journalPath, 'a', 0o600);
      try { const b = Buffer.from(line); let offset = 0; while (offset < b.length) offset += fs.writeSync(fd, b, offset, b.length - offset); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
    }
    chainHash = event.eventHash;
    return event;
  }
  function bucketFor(key, now) {
    let b = buckets.get(key);
    if (!b) { b = { tokens: bucketCapacity, at: now }; buckets.set(key, b); }
    const elapsed = Math.max(0, now - b.at);
    b.tokens = Math.min(bucketCapacity, b.tokens + elapsed * refillPerSecond / 1000);
    b.at = now;
    return b;
  }
  function limitFor(map, key, fallback) {
    const n = map[key];
    return Number.isSafeInteger(n) && n > 0 ? n : fallback;
  }
  function count(map, key) { return map.get(key) || 0; }
  function priority(value) { return PRIORITIES.includes(value) ? value : 'NORMAL'; }
  function decision(request, now) {
    const service = String(request.service || 'default');
    const dot = String(request.dot || 'default');
    const p = priority(request.priority);
    const cost = integer(request.cost ?? 1, 'token_cost', 1, bucketCapacity);
    const quotaKey = String(request.quotaKey || service);
    const bucket = bucketFor('service:' + service, now);
    const dotBucket = bucketFor('dot:' + dot, now);
    const quotaLimit = quotaLimits[quotaKey];
    const reasons = [];
    if (bucket.tokens < cost || dotBucket.tokens < cost) reasons.push('rate_limited');
    if (active >= maxConcurrent) reasons.push('concurrency_limit');
    if (count(activeByService, service) >= limitFor(serviceLimits, service, maxConcurrent)) reasons.push('service_limit');
    if (count(activeByDot, dot) >= limitFor(dotLimits, dot, maxConcurrent)) reasons.push('dot_limit');
    if (Number.isSafeInteger(quotaLimit) && count(quotaUsed, quotaKey) + cost > quotaLimit) reasons.push('quota_exhausted');
    if (reasons.length) return { admitted: false, status: 429, retryAfter: retryAfterSeconds, reasons, service, dot, priority: p, cost };
    bucket.tokens -= cost; dotBucket.tokens -= cost;
    quotaUsed.set(quotaKey, count(quotaUsed, quotaKey) + cost);
    active++; activeByService.set(service, count(activeByService, service) + 1); activeByDot.set(dot, count(activeByDot, dot) + 1);
    admitted++;
    const id = ++sequence;
    append('admitted', { id, service, dot, priority: p, cost, at: now });
    let released = false;
    return { admitted: true, id, service, dot, priority: p, release() {
      if (released) return;
      released = true; active = Math.max(0, active - 1);
      activeByService.set(service, Math.max(0, count(activeByService, service) - 1));
      activeByDot.set(dot, Math.max(0, count(activeByDot, dot) - 1));
      completed++; append('released', { id, service, dot, at: clock() });
    } };
  }
  function enqueue(request) {
    const p = priority(request.priority);
    const size = PRIORITIES.reduce((n, key) => n + queues[key].length, 0);
    if (size >= maxQueue) { shed++; append('shed', { reason: 'queue_full', priority: p, requestId: request.id || null }); return { queued: false, status: 429, retryAfter: retryAfterSeconds, reason: 'queue_full' }; }
    const item = { ...request, priority: p, enqueuedAt: clock(), sequence: ++sequence, virtualFinish: 0 };
    const weight = WEIGHTS[p];
    item.virtualFinish = Math.max(virtualTime, lastGranted ? lastGranted.virtualFinish : 0) + 1 / weight;
    queues[p].push(item); queued++;
    append('queued', { id: item.id || String(item.sequence), priority: p, sequence: item.sequence, at: item.enqueuedAt });
    return { queued: true, sequence: item.sequence, queueDepth: size + 1 };
  }
  function next() {
    const now = clock();
    const all = PRIORITIES.flatMap(p => queues[p]);
    if (!all.length) return null;
    const aged = all.filter(item => now - item.enqueuedAt >= agingMs);
    let chosen;
    if (aged.length) chosen = aged.sort((a, b) => a.enqueuedAt - b.enqueuedAt || a.sequence - b.sequence)[0];
    else chosen = all.sort((a, b) => a.virtualFinish - b.virtualFinish || a.sequence - b.sequence)[0];
    queues[chosen.priority].splice(queues[chosen.priority].indexOf(chosen), 1);
    virtualTime = Math.max(virtualTime, chosen.virtualFinish);
    lastGranted = chosen;
    waitSamples.push(Math.max(0, now - chosen.enqueuedAt));
    if (waitSamples.length > 2048) waitSamples.shift();
    append('dequeued', { id: chosen.id || String(chosen.sequence), priority: chosen.priority, waitMs: Math.max(0, now - chosen.enqueuedAt) });
    return chosen;
  }
  function snapshot() {
    const sorted = [...waitSamples].sort((a,b)=>a-b);
    const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * .95) - 1)] : 0;
    return { schema: 'heavenzfire.admission-metrics.v1', admitted, shed, queued, completed, active, queueDepth: PRIORITIES.reduce((n,p)=>n+queues[p].length,0), queueByPriority: Object.fromEntries(PRIORITIES.map(p=>[p,queues[p].length])), waitP95Ms: p95, maxConcurrent, maxQueue, replayHead: chainHash };
  }
  function replay(events) {
    if (!Array.isArray(events)) throw new TypeError('events_must_be_array');
    let previous = ZERO_HASH, expected = 1;
    const decisions = [];
    for (const event of events) {
      const unsigned = { ...event }; delete unsigned.eventHash;
      if (event.schema !== 'heavenzfire.admission-event.v1' || event.seq !== expected++ || event.previousHash !== previous || sha(canonical(unsigned)) !== event.eventHash) throw new Error('admission_wal_chain_invalid');
      previous = event.eventHash;
      if (event.type === 'admitted' || event.type === 'shed') decisions.push({ type: event.type, ...event.payload });
    }
    return { decisions, head: previous, events: events.length };
  }
  function readJournal() {
    if (!journalPath || !fs.existsSync(journalPath)) return [];
    const raw = fs.readFileSync(journalPath, 'utf8');
    if (raw && !raw.endsWith('\n')) throw new Error('admission_wal_torn_record');
    const events = raw.split('\n').filter(Boolean).map(line => JSON.parse(line));
    replay(events);
    return events;
  }
  function restore() {
    const events = readJournal();
    const checked = replay(events);
    eventSeq = events.length; chainHash = checked.head;
    return checked;
  }
  return Object.freeze({ tryAcquire(request = {}) { const result = decision(request, clock()); if (!result.admitted) { shed++; append('shed', { service: result.service, dot: result.dot, priority: result.priority, reasons: result.reasons, at: clock() }); } return result; }, enqueue, next, snapshot, replay, restore });
}

module.exports = { PRIORITIES, WEIGHTS, createAdmissionController };
