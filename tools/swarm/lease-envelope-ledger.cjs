'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');

const SCHEMA = 'heavenzfire.lease-envelope-ledger.v1';
const EVENT_SCHEMA = 'heavenzfire.lease-event.v1';
const EXIT = Object.freeze({ GO: 0, HOLD: 1, FAIL: 2, USAGE: 4, OPERATIONAL: 5 });
const ZERO = '0'.repeat(64);
const ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const MAX_TTL_MS = 15 * 60 * 1000;

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
function sha256(value) { return crypto.createHash('sha256').update(typeof value === 'string' ? value : canonical(value), 'utf8').digest('hex'); }
function validId(value) { return typeof value === 'string' && ID.test(value); }
function validTime(value) { return Number.isSafeInteger(value) && value >= 0; }

function createLeaseEnvelopeLedger(input = {}) {
  const errors = [], holds = [], events = [], leases = new Map(), generations = new Map();
  if (!input || typeof input !== 'object' || Array.isArray(input)) return report('FAIL', ['input_must_be_object'], [], events, leases, generations);
  const commands = input.commands;
  if (!Array.isArray(commands) || commands.length > 10000) return report('FAIL', ['commands_must_be_array_max_10000'], [], events, leases, generations);
  let previousHash = ZERO, lastNowMs = -1;
  const append = (type, fields) => {
    const unsigned = { schema: EVENT_SCHEMA, sequence: events.length + 1, type, previousHash, ...fields };
    const event = { ...unsigned, eventHash: sha256(unsigned) };
    events.push(event); previousHash = event.eventHash;
  };
  const expireAt = nowMs => {
    for (const [taskId, lease] of [...leases.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      if (lease.status === 'ACTIVE' && nowMs >= lease.expiresAtMs) {
        lease.status = 'EXPIRED';
        append('LEASE_EXPIRED', { taskId, leaseId: lease.leaseId, ownerId: lease.ownerId, fencingToken: lease.fencingToken, atMs: nowMs, expiresAtMs: lease.expiresAtMs });
      }
    }
  };
  const results = [];
  for (let index = 0; index < commands.length; index++) {
    const c = commands[index];
    if (!c || typeof c !== 'object' || Array.isArray(c)) { errors.push('command_' + index + '_must_be_object'); continue; }
    const { action, taskId, leaseId, ownerId, nowMs } = c;
    if (!['ACQUIRE', 'RENEW', 'RELEASE'].includes(action) || !validId(taskId) || !validId(leaseId) || !validId(ownerId) || !validTime(nowMs)) {
      errors.push('command_' + index + '_invalid_fields'); continue;
    }
    if (nowMs < lastNowMs) { errors.push('command_' + index + '_time_regressed'); continue; }
    lastNowMs = nowMs;
    const ttlMs = c.ttlMs === undefined ? 30000 : c.ttlMs;
    if (action !== 'RELEASE' && (!Number.isSafeInteger(ttlMs) || ttlMs < 1000 || ttlMs > MAX_TTL_MS)) {
      errors.push('command_' + index + '_ttl_out_of_range'); continue;
    }
    expireAt(nowMs);
    const current = leases.get(taskId);
    if (action === 'ACQUIRE') {
      if (current && current.status === 'ACTIVE') {
        if (current.leaseId === leaseId && current.ownerId === ownerId) {
          results.push({ sequence: index + 1, action, decision: 'IDEMPOTENT', taskId, leaseId, fencingToken: current.fencingToken, expiresAtMs: current.expiresAtMs });
        } else {
          holds.push('lease_held_' + taskId);
          results.push({ sequence: index + 1, action, decision: 'HOLD', taskId, currentOwnerId: current.ownerId, fencingToken: current.fencingToken, expiresAtMs: current.expiresAtMs });
        }
        continue;
      }
      const fencingToken = (generations.get(taskId) || 0) + 1;
      generations.set(taskId, fencingToken);
      const lease = { taskId, leaseId, ownerId, fencingToken, issuedAtMs: nowMs, expiresAtMs: nowMs + ttlMs, status: 'ACTIVE' };
      leases.set(taskId, lease);
      append('LEASE_ACQUIRED', { ...lease });
      results.push({ sequence: index + 1, action, decision: 'GO', taskId, leaseId, ownerId, fencingToken, expiresAtMs: lease.expiresAtMs });
      continue;
    }
    const token = c.fencingToken;
    if (!Number.isSafeInteger(token) || !current || current.status !== 'ACTIVE' || current.leaseId !== leaseId || current.ownerId !== ownerId || current.fencingToken !== token) {
      holds.push('lease_fence_rejected_' + taskId);
      results.push({ sequence: index + 1, action, decision: 'HOLD', taskId, reason: 'lease_missing_expired_or_stale_fence' });
      continue;
    }
    if (action === 'RENEW') {
      current.expiresAtMs = nowMs + ttlMs;
      append('LEASE_RENEWED', { taskId, leaseId, ownerId, fencingToken: token, atMs: nowMs, expiresAtMs: current.expiresAtMs });
      results.push({ sequence: index + 1, action, decision: 'GO', taskId, leaseId, fencingToken: token, expiresAtMs: current.expiresAtMs });
    } else {
      current.status = 'RELEASED';
      append('LEASE_RELEASED', { taskId, leaseId, ownerId, fencingToken: token, atMs: nowMs });
      results.push({ sequence: index + 1, action, decision: 'GO', taskId, leaseId, fencingToken: token });
    }
  }
  const verdict = errors.length ? 'FAIL' : holds.length ? 'HOLD' : 'GO';
  return report(verdict, errors, holds, events, leases, generations, results);
}

function report(verdict, errors, holds, events, leases, generations, results = []) {
  const leaseRows = [...leases.values()].sort((a, b) => a.taskId.localeCompare(b.taskId)).map(x => ({ ...x }));
  const payload = {
    schema: SCHEMA, verdict, exitCode: EXIT[verdict], planOnly: true,
    dispatchPerformed: false, dispatchAuthorized: false,
    fencing: { monotonicPerTask: true, staleOwnerMutationsRejected: true },
    counts: { commands: results.length, events: events.length, active: leaseRows.filter(x => x.status === 'ACTIVE').length, expired: leaseRows.filter(x => x.status === 'EXPIRED').length, released: leaseRows.filter(x => x.status === 'RELEASED').length },
    leases: leaseRows, generations: Object.fromEntries([...generations.entries()].sort(([a], [b]) => a.localeCompare(b))),
    results, events, errors: [...new Set(errors)].sort(), holds: [...new Set(holds)].sort()
  };
  return { ...payload, integrity: { algorithm: 'SHA-256', sha256: sha256(payload) } };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--help') return { help: true };
    if (!['--input', '--output'].includes(argv[i]) || !argv[i + 1] || argv[i + 1].startsWith('--') || args[argv[i].slice(2)]) throw new Error('usage_invalid');
    args[argv[i].slice(2)] = argv[++i];
  }
  if (!args.input) throw new Error('usage_requires_input');
  return args;
}
function main(argv) {
  try {
    const args = parseArgs(argv);
    if (args.help) { process.stdout.write('node lease-envelope-ledger.cjs --input request.json [--output ledger.json]\\n'); return EXIT.GO; }
    const result = createLeaseEnvelopeLedger(JSON.parse(fs.readFileSync(args.input, 'utf8')));
    const output = JSON.stringify(result, null, 2) + '\\n';
    if (args.output) fs.writeFileSync(args.output, output, { flag: 'wx', mode: 0o600 });
    process.stdout.write(output); return result.exitCode;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\\n');
    return String(error.message || error).startsWith('usage') ? EXIT.USAGE : EXIT.OPERATIONAL;
  }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { SCHEMA, EVENT_SCHEMA, EXIT, ZERO, MAX_TTL_MS, canonical, sha256, createLeaseEnvelopeLedger, parseArgs, main };
