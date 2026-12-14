'use strict';
const fs = require('node:fs');
const { verifyLedger, SCHEMA: LEDGER_SCHEMA } = require('../FieldCore/evidence-ledger.cjs');
const SCHEMA = 'heavenzfire.local-aggregate-analytics.v1';
const EVENT_NAMES = Object.freeze(['task_completed','task_failed','model_request_completed','model_request_failed','cache_hit','cache_miss','policy_denied']);
const ALLOWED = new Set(EVENT_NAMES);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
function utcDay(value) {
  const date = value == null ? new Date() : new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError('occurredAt must be a valid date');
  return date.toISOString().slice(0, 10);
}
function safeCount(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError(field + ' must be a non-negative safe integer');
  return value;
}
function validateEventName(name) {
  if (typeof name !== 'string' || !ALLOWED.has(name)) throw new TypeError('eventName is not in the fixed aggregate allowlist');
  return name;
}
class LocalAggregateAnalytics {
  #daily = new Map();
  record(eventName, occurredAt) {
    const name = validateEventName(eventName);
    const day = utcDay(occurredAt);
    let bucket = this.#daily.get(day);
    if (!bucket) { bucket = Object.fromEntries(EVENT_NAMES.map(key => [key, 0])); this.#daily.set(day, bucket); }
    if (bucket[name] === Number.MAX_SAFE_INTEGER) throw new RangeError('aggregate counter exhausted');
    bucket[name] += 1;
    return this.snapshot();
  }
  snapshot() {
    const days = {};
    for (const [day, counters] of [...this.#daily.entries()].sort(([a], [b]) => a.localeCompare(b))) days[day] = { ...counters };
    const totals = Object.fromEntries(EVENT_NAMES.map(name => [name, 0]));
    for (const counters of Object.values(days)) for (const name of EVENT_NAMES) {
      const next = totals[name] + counters[name];
      if (!Number.isSafeInteger(next)) throw new RangeError('aggregate total exhausted');
      totals[name] = next;
    }
    return { schema: SCHEMA, granularity: 'utc_day', totals, days };
  }
  static fromSnapshot(snapshot) {
    if (!snapshot || snapshot.schema !== SCHEMA || snapshot.granularity !== 'utc_day' || !snapshot.days || typeof snapshot.days !== 'object' || Array.isArray(snapshot.days)) throw new TypeError('unsupported aggregate snapshot');
    const analytics = new LocalAggregateAnalytics();
    for (const [day, counters] of Object.entries(snapshot.days)) {
      const parsedDay = new Date(day + 'T00:00:00.000Z');
      if (!DAY_RE.test(day) || Number.isNaN(parsedDay.getTime()) || parsedDay.toISOString().slice(0, 10) !== day || !counters || typeof counters !== 'object' || Array.isArray(counters)) throw new TypeError('invalid aggregate day');
      const bucket = Object.fromEntries(EVENT_NAMES.map(name => [name, 0]));
      for (const [name, count] of Object.entries(counters)) { validateEventName(name); bucket[name] = safeCount(count, name); }
      analytics.#daily.set(day, bucket);
    }
    return analytics;
  }
}
function projectLedgerEntries(entries) {
  if (!Array.isArray(entries)) throw new TypeError('entries must be an array');
  const analytics = new LocalAggregateAnalytics();
  for (const entry of entries) {
    if (!entry || entry.schema !== LEDGER_SCHEMA || !entry.event || typeof entry.event !== 'object') throw new TypeError('invalid evidence ledger entry');
    if (!ALLOWED.has(entry.event.kind)) continue;
    if (typeof entry.event.observedAt !== 'string' || !entry.event.observedAt.trim()) throw new TypeError('allowlisted ledger events require observedAt');
    analytics.record(entry.event.kind, entry.event.observedAt);
  }
  return analytics.snapshot();
}
function projectEvidenceLedger(ledgerPath) {
  if (typeof ledgerPath !== 'string' || !ledgerPath.trim()) throw new TypeError('ledgerPath must be a non-empty path');
  const integrity = verifyLedger(ledgerPath);
  if (!integrity.ok) throw new Error('evidence ledger verification failed');
  if (!fs.existsSync(ledgerPath)) return new LocalAggregateAnalytics().snapshot();
  const lines = fs.readFileSync(ledgerPath, 'utf8').split(/\r?\n/).filter(Boolean);
  const entries = lines.map((line, index) => { try { return JSON.parse(line); } catch { throw new Error('invalid evidence ledger JSON at line ' + (index + 1)); } });
  return projectLedgerEntries(entries);
}
module.exports = { SCHEMA, EVENT_NAMES, LocalAggregateAnalytics, projectLedgerEntries, projectEvidenceLedger };
