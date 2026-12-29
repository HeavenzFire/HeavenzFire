'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');

const SCHEMA = 'heavenzfire.dispatch-window-ledger.v1';
const EVENT_SCHEMA = 'heavenzfire.dispatch-window-event.v1';
const EXIT = Object.freeze({ GO: 0, HOLD: 1, FAIL: 2, USAGE: 4, OPERATIONAL: 5 });
const ZERO = '0'.repeat(64);
const ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const ACTIONS = Object.freeze(['OPEN', 'CLOSE']);
const MAX_COMMANDS = 20000;
const MAX_WINDOWS = 10000;

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function sha256(value) {
  return crypto.createHash('sha256')
    .update(typeof value === 'string' ? value : canonical(value), 'utf8')
    .digest('hex');
}

function validId(value) {
  return typeof value === 'string' && ID.test(value);
}

function createDispatchWindowLedger(input = {}) {
  const errors = [];
  const holds = [];
  const results = [];
  const events = [];
  const windows = new Map();
  const commandIds = new Map();

  if (!isRecord(input)) return report('FAIL', ['input_must_be_object'], [], [], [], windows);
  if (!Array.isArray(input.commands) || input.commands.length > MAX_COMMANDS) {
    return report('FAIL', ['commands_must_be_array_max_20000'], [], [], [], windows);
  }

  let previousHash = ZERO;
  let lastNowMs = -1;

  const append = (type, fields) => {
    const unsigned = {
      schema: EVENT_SCHEMA,
      sequence: events.length + 1,
      type,
      previousHash,
      ...fields
    };
    const event = { ...unsigned, eventHash: sha256(unsigned) };
    events.push(event);
    previousHash = event.eventHash;
  };

  for (let index = 0; index < input.commands.length; index++) {
    const command = input.commands[index];
    if (!isRecord(command)) {
      errors.push('command_' + index + '_must_be_object');
      results.push({ sequence: index + 1, decision: 'FAIL', reason: 'command_must_be_object' });
      continue;
    }

    const { action, windowId, commandId, nowMs } = command;
    const reason = command.reason === undefined ? null : command.reason;
    if (!ACTIONS.includes(action) || !validId(windowId) || !validId(commandId) ||
        !Number.isSafeInteger(nowMs) || nowMs < 0 ||
        (reason !== null && (typeof reason !== 'string' || reason.length > 256))) {
      errors.push('command_' + index + '_invalid_fields');
      results.push({ sequence: index + 1, decision: 'FAIL', reason: 'invalid_fields' });
      continue;
    }
    if (nowMs < lastNowMs) {
      errors.push('command_' + index + '_time_regressed');
      results.push({ sequence: index + 1, decision: 'FAIL', windowId, reason: 'time_regressed' });
      continue;
    }
    lastNowMs = nowMs;

    const identity = { action, windowId, reason };
    const fingerprint = sha256(identity);
    const prior = commandIds.get(commandId);
    if (prior) {
      if (prior.fingerprint === fingerprint) {
        results.push({
          sequence: index + 1,
          decision: 'IDEMPOTENT',
          action,
          windowId,
          commandId,
          eventSequence: prior.eventSequence
        });
      } else {
        errors.push('command_id_reused_' + commandId);
        results.push({ sequence: index + 1, decision: 'FAIL', action, windowId, commandId, reason: 'command_id_reused_with_different_payload' });
      }
      continue;
    }

    const current = windows.get(windowId);
    if (action === 'OPEN') {
      const active = [...windows.values()].find(window => window.status === 'OPEN');
      if (current) {
        holds.push('window_already_exists_' + windowId);
        results.push({ sequence: index + 1, decision: 'HOLD', action, windowId, status: current.status, reason: 'window_lifecycle_is_immutable' });
        continue;
      }
      if (active) {
        holds.push('another_window_is_open_' + active.windowId);
        results.push({ sequence: index + 1, decision: 'HOLD', action, windowId, activeWindowId: active.windowId, reason: 'only_one_dispatch_window_may_be_open' });
        continue;
      }
      if (windows.size >= MAX_WINDOWS) {
        errors.push('maximum_windows_exceeded');
        results.push({ sequence: index + 1, decision: 'FAIL', action, windowId, reason: 'maximum_windows_exceeded' });
        continue;
      }
      const eventSequence = events.length + 1;
      const opened = { windowId, status: 'OPEN', openedAtMs: nowMs, closedAtMs: null, openCommandId: commandId, closeCommandId: null, openReason: reason, closeReason: null, openEventSequence: eventSequence, closeEventSequence: null };
      append('DISPATCH_WINDOW_OPENED', { windowId, commandId, atMs: nowMs, reason });
      windows.set(windowId, opened);
      commandIds.set(commandId, { fingerprint, eventSequence });
      results.push({ sequence: index + 1, decision: 'GO', action, windowId, commandId, status: 'OPEN', eventSequence });
      continue;
    }

    if (!current) {
      holds.push('window_not_open_' + windowId);
      results.push({ sequence: index + 1, decision: 'HOLD', action, windowId, reason: 'close_requires_an_open_window' });
      continue;
    }
    if (current.status !== 'OPEN') {
      holds.push('window_already_closed_' + windowId);
      results.push({ sequence: index + 1, decision: 'HOLD', action, windowId, status: current.status, reason: 'closed_window_is_immutable' });
      continue;
    }

    const eventSequence = events.length + 1;
    append('DISPATCH_WINDOW_CLOSED', { windowId, commandId, atMs: nowMs, openedAtMs: current.openedAtMs, reason });
    current.status = 'CLOSED';
    current.closedAtMs = nowMs;
    current.closeCommandId = commandId;
    current.closeReason = reason;
    current.closeEventSequence = eventSequence;
    commandIds.set(commandId, { fingerprint, eventSequence });
    results.push({ sequence: index + 1, decision: 'GO', action, windowId, commandId, status: 'CLOSED', eventSequence });
  }

  const verdict = errors.length ? 'FAIL' : holds.length ? 'HOLD' : 'GO';
  return report(verdict, errors, holds, results, events, windows);
}

function report(verdict, errors, holds, results, events, windows) {
  const rows = [...windows.values()]
    .sort((a, b) => a.openedAtMs - b.openedAtMs || (a.windowId < b.windowId ? -1 : a.windowId > b.windowId ? 1 : 0))
    .map(window => ({ ...window }));
  const payload = {
    schema: SCHEMA,
    verdict,
    exitCode: EXIT[verdict],
    planOnly: true,
    dispatchPerformed: false,
    dispatchAuthorized: false,
    lifecycle: {
      oneActiveWindowAtATime: true,
      openAndCloseAreExplicit: true,
      closedWindowsAreImmutable: true,
      commandReplayIsIdempotent: true,
      durableAcrossProcesses: false
    },
    counts: {
      commands: results.length,
      windows: rows.length,
      opened: rows.filter(window => window.openEventSequence !== null).length,
      closed: rows.filter(window => window.status === 'CLOSED').length,
      open: rows.filter(window => window.status === 'OPEN').length,
      events: events.length,
      idempotent: results.filter(result => result.decision === 'IDEMPOTENT').length,
      held: results.filter(result => result.decision === 'HOLD').length,
      failed: results.filter(result => result.decision === 'FAIL').length
    },
    windows: rows,
    results,
    events,
    errors: [...new Set(errors)].sort(),
    holds: [...new Set(holds)].sort()
  };
  return { ...payload, integrity: { algorithm: 'SHA-256', sha256: sha256(payload) } };
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === '--help') return { help: true };
    if (!['--input', '--output'].includes(argv[index]) || !argv[index + 1] ||
        argv[index + 1].startsWith('--') || args[argv[index].slice(2)]) {
      throw new Error('usage_invalid');
    }
    args[argv[index].slice(2)] = argv[++index];
  }
  if (!args.input) throw new Error('usage_requires_input');
  return args;
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      process.stdout.write('node dispatch-window-ledger.cjs --input request.json [--output ledger.json]\n');
      return EXIT.GO;
    }
    const input = JSON.parse(fs.readFileSync(args.input, 'utf8'));
    const result = createDispatchWindowLedger(input);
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

module.exports = {
  SCHEMA, EVENT_SCHEMA, EXIT, ZERO, ACTIONS, MAX_COMMANDS, MAX_WINDOWS,
  canonical, sha256, createDispatchWindowLedger, parseArgs, main
};
