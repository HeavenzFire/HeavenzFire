'use strict';

const fs = require('node:fs');

const SCHEMA = 'heavenzfire.window-guard.v1';
const EXIT = Object.freeze({ GO: 0, HOLD: 1, FAIL: 2, USAGE: 4, OPERATIONAL: 5 });
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MAX_COMMANDS = 20000;
const MAX_CAPACITY = 10000;
const MAX_TTL_MS = 86400000;

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function validId(value) {
  return typeof value === 'string' && ID.test(value);
}
function createWindowGuard(input = {}) {
  const errors = [], holds = [], results = [], windows = new Map(), commands = new Map();
  if (!record(input)) return report('FAIL', ['input_must_be_object'], [], [], windows, 0);
  const capacity = input.capacity === undefined ? 10000 : input.capacity;
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > MAX_CAPACITY)
    return report('FAIL', ['capacity_must_be_integer_1_to_10000'], [], [], windows, 0);
  if (!Array.isArray(input.commands) || input.commands.length > MAX_COMMANDS)
    return report('FAIL', ['commands_must_be_array_max_20000'], [], [], windows, capacity);

  let lastNowMs = -1, nextFence = 1;
  const expire = nowMs => {
    for (const row of windows.values()) {
      if (row.status === 'ACTIVE' && nowMs >= row.expiresAtMs) {
        row.status = 'EXPIRED';
        row.expiredAtMs = row.expiresAtMs;
      }
    }
  };

  for (let i = 0; i < input.commands.length; i++) {
    const cmd = input.commands[i];
    if (!record(cmd)) {
      errors.push('command_' + i + '_must_be_object');
      results.push({ sequence: i + 1, decision: 'FAIL', reason: 'command_must_be_object' });
      continue;
    }
    const { action, windowId, ownerId, commandId, nowMs, ttlMs, fence } = cmd;
    if (!['ACQUIRE', 'RENEW', 'RELEASE', 'CHECK'].includes(action) ||
        !validId(windowId) || !validId(ownerId) || !validId(commandId) ||
        !Number.isSafeInteger(nowMs) || nowMs < 0 ||
        ((action === 'ACQUIRE' || action === 'RENEW') &&
          (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > MAX_TTL_MS)) ||
        (action !== 'ACQUIRE' && action !== 'CHECK' && (!Number.isSafeInteger(fence) || fence < 1))) {
      errors.push('command_' + i + '_invalid_fields');
      results.push({ sequence: i + 1, decision: 'FAIL', reason: 'invalid_fields' });
      continue;
    }
    const fingerprint = JSON.stringify([action, windowId, ownerId, nowMs, ttlMs ?? null, fence ?? null]);
    if (commands.has(commandId)) {
      const prior = commands.get(commandId);
      if (prior.fingerprint === fingerprint) {
        results.push({ sequence: i + 1, decision: 'IDEMPOTENT', commandId, eventSequence: prior.eventSequence });
      } else {
        errors.push('command_id_reused_' + commandId);
        results.push({ sequence: i + 1, decision: 'FAIL', commandId, reason: 'command_id_reused_with_different_payload' });
      }
      continue;
    }
    if (nowMs < lastNowMs) {
      errors.push('command_' + i + '_time_regressed');
      results.push({ sequence: i + 1, decision: 'FAIL', reason: 'time_regressed' });
      continue;
    }
    lastNowMs = nowMs;
    expire(nowMs);
    const current = windows.get(windowId);
    const activeCount = () => [...windows.values()].filter(row => row.status === 'ACTIVE').length;
    let decision = 'HOLD', reason = 'not_admitted', eventSequence = null, assignedFence = null;

    if (action === 'ACQUIRE') {
      if (current && current.status === 'ACTIVE') reason = 'window_already_active';
      else if (activeCount() >= capacity) reason = 'capacity_exhausted';
      else {
        assignedFence = nextFence++;
        const row = {
          windowId, ownerId, status: 'ACTIVE', fence: assignedFence,
          acquiredAtMs: nowMs, expiresAtMs: nowMs + ttlMs,
          expiredAtMs: null, releasedAtMs: null
        };
        windows.set(windowId, row);
        decision = 'GO'; reason = 'acquired'; eventSequence = i + 1;
      }
    } else if (!current || current.status !== 'ACTIVE') {
      reason = current && current.status === 'EXPIRED' ? 'window_expired' : 'window_not_active';
    } else if (current.ownerId !== ownerId || (action !== 'CHECK' && current.fence !== fence)) {
      reason = 'fencing_token_mismatch';
    } else if (action === 'CHECK') {
      decision = 'GO'; reason = 'current_fence_valid'; assignedFence = current.fence;
    } else if (action === 'RENEW') {
      current.expiresAtMs = nowMs + ttlMs;
      decision = 'GO'; reason = 'renewed'; assignedFence = current.fence; eventSequence = i + 1;
    } else {
      current.status = 'RELEASED'; current.releasedAtMs = nowMs;
      decision = 'GO'; reason = 'released'; assignedFence = current.fence; eventSequence = i + 1;
    }
    if (decision === 'HOLD') holds.push(reason);
    commands.set(commandId, { fingerprint, eventSequence });
    results.push({
      sequence: i + 1, decision, action, windowId, ownerId, commandId,
      fence: assignedFence === null ? (current ? current.fence : null) : assignedFence,
      reason, eventSequence
    });
  }

  const verdict = errors.length ? 'FAIL' : holds.length ? 'HOLD' : 'GO';
  return report(verdict, errors, holds, results, windows, capacity);
}

function report(verdict, errors, holds, results, windows, capacity) {
  const rows = [...windows.values()].sort((a, b) => a.fence - b.fence).map(row => ({ ...row }));
  const payload = {
    schema: SCHEMA, verdict, exitCode: EXIT[verdict],
    planOnly: true, dispatchPerformed: false, dispatchAuthorized: false,
    policy: { capacity, expiryBoundary: 'nowMs_greater_than_or_equal_expiresAtMs', fencing: 'monotonic_per_acquire', durableAcrossProcesses: false },
    counts: {
      commands: results.length, windows: rows.length,
      active: rows.filter(row => row.status === 'ACTIVE').length,
      expired: rows.filter(row => row.status === 'EXPIRED').length,
      released: rows.filter(row => row.status === 'RELEASED').length,
      acquired: results.filter(row => row.action === 'ACQUIRE' && row.decision === 'GO').length,
      held: results.filter(row => row.decision === 'HOLD').length,
      failed: results.filter(row => row.decision === 'FAIL').length,
      idempotent: results.filter(row => row.decision === 'IDEMPOTENT').length
    },
    windows: rows, results, errors: [...new Set(errors)].sort(), holds: [...new Set(holds)].sort()
  };
  return payload;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--help') return { help: true };
    if (!['--input', '--output'].includes(argv[i]) || !argv[i + 1] ||
        argv[i + 1].startsWith('--') || args[argv[i].slice(2)])
      throw new Error('usage_invalid');
    args[argv[i].slice(2)] = argv[++i];
  }
  if (!args.input) throw new Error('usage_requires_input');
  return args;
}
function main(argv) {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      process.stdout.write('node window-guard.cjs --input request.json [--output guard.json]\n');
      return EXIT.GO;
    }
    const result = createWindowGuard(JSON.parse(fs.readFileSync(args.input, 'utf8')));
    const output = JSON.stringify(result, null, 2) + '\n';
    if (args.output) fs.writeFileSync(args.output, output, { flag: 'wx', mode: 0o600 });
    process.stdout.write(output);
    return result.exitCode;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    return String(error.message || error).startsWith('usage') ? EXIT.USAGE : EXIT.OPERATIONAL;
  }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { SCHEMA, EXIT, MAX_COMMANDS, MAX_CAPACITY, MAX_TTL_MS, createWindowGuard, parseArgs, main };
