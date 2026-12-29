'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');

const SCHEMA = 'heavenzfire.slot-receipt-ledger.v1';
const EVENT_SCHEMA = 'heavenzfire.slot-receipt-event.v1';
const EXIT = Object.freeze({ GO: 0, HOLD: 1, FAIL: 2, USAGE: 4, OPERATIONAL: 5 });
const ZERO = '0'.repeat(64);
const ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const OUTCOMES = Object.freeze(['SUCCEEDED', 'FAILED', 'CANCELLED', 'EXPIRED']);
const MAX_COMMANDS = 10000;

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

function identityOf(command) {
  return {
    slotId: command.slotId,
    receiptId: command.receiptId,
    attemptId: command.attemptId,
    workerId: command.workerId,
    fencingToken: command.fencingToken,
    outcome: command.outcome,
    resultSha256: command.resultSha256
  };
}

function createSlotReceiptLedger(input = {}) {
  const errors = [];
  const holds = [];
  const results = [];
  const events = [];
  const slots = new Map();
  const receiptIds = new Map();
  if (!isRecord(input)) return report('FAIL', ['input_must_be_object'], [], [], [], slots);
  if (!Array.isArray(input.commands) || input.commands.length > MAX_COMMANDS) {
    return report('FAIL', ['commands_must_be_array_max_10000'], [], [], [], slots);
  }

  let previousHash = ZERO;
  let lastNowMs = -1;
  const append = (receipt, acceptedAtMs) => {
    const unsigned = {
      schema: EVENT_SCHEMA,
      sequence: events.length + 1,
      type: 'SLOT_TERMINAL_RECEIPT_ACCEPTED',
      previousHash,
      receipt,
      acceptedAtMs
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
    const {
      slotId, receiptId, attemptId, workerId, fencingToken,
      outcome, nowMs, resultSha256
    } = command;
    if (!validId(slotId) || !validId(receiptId) || !validId(attemptId) ||
        !validId(workerId) || !Number.isSafeInteger(fencingToken) || fencingToken < 1 ||
        !OUTCOMES.includes(outcome) || !Number.isSafeInteger(nowMs) || nowMs < 0 ||
        !SHA256.test(resultSha256 || '')) {
      errors.push('command_' + index + '_invalid_receipt_fields');
      results.push({ sequence: index + 1, decision: 'FAIL', slotId: validId(slotId) ? slotId : null, reason: 'invalid_receipt_fields' });
      continue;
    }
    if (nowMs < lastNowMs) {
      errors.push('command_' + index + '_time_regressed');
      results.push({ sequence: index + 1, decision: 'FAIL', slotId, reason: 'time_regressed' });
      continue;
    }
    lastNowMs = nowMs;

    const receipt = identityOf(command);
    const fingerprint = sha256(receipt);
    const priorReceipt = receiptIds.get(receiptId);
    if (priorReceipt) {
      if (priorReceipt.fingerprint === fingerprint && priorReceipt.slotId === slotId) {
        results.push({ sequence: index + 1, decision: 'IDEMPOTENT', slotId, receiptId, eventSequence: priorReceipt.eventSequence });
      } else {
        errors.push('receipt_id_reused_' + receiptId);
        results.push({ sequence: index + 1, decision: 'FAIL', slotId, receiptId, reason: 'receipt_id_reused_with_different_payload' });
      }
      continue;
    }

    const terminal = slots.get(slotId);
    if (terminal) {
      holds.push('slot_already_terminal_' + slotId);
      results.push({
        sequence: index + 1,
        decision: 'HOLD',
        slotId,
        receiptId,
        terminalReceiptId: terminal.receiptId,
        terminalOutcome: terminal.outcome,
        reason: 'terminal_receipt_is_immutable'
      });
      continue;
    }

    const eventSequence = events.length + 1;
    append(receipt, nowMs);
    const accepted = { ...receipt, acceptedAtMs: nowMs, eventSequence };
    slots.set(slotId, accepted);
    receiptIds.set(receiptId, { slotId, fingerprint, eventSequence });
    results.push({ sequence: index + 1, decision: 'GO', slotId, receiptId, outcome, eventSequence });
  }

  const verdict = errors.length ? 'FAIL' : holds.length ? 'HOLD' : 'GO';
  return report(verdict, errors, holds, results, events, slots);
}

function report(verdict, errors, holds, results, events, slots) {
  const receipts = [...slots.values()]
    .sort((a, b) => a.slotId < b.slotId ? -1 : a.slotId > b.slotId ? 1 : 0)
    .map(receipt => ({ ...receipt }));
  const payload = {
    schema: SCHEMA,
    verdict,
    exitCode: EXIT[verdict],
    planOnly: true,
    dispatchPerformed: false,
    dispatchAuthorized: false,
    exactlyOnce: {
      scope: 'one deterministic ledger invocation',
      terminalReceiptPerSlot: true,
      duplicateReceiptIdempotent: true,
      conflictingTerminalReceiptHeld: true,
      durableAcrossProcesses: false
    },
    counts: {
      commands: results.length,
      accepted: receipts.length,
      events: events.length,
      idempotent: results.filter(result => result.decision === 'IDEMPOTENT').length,
      held: results.filter(result => result.decision === 'HOLD').length,
      failed: results.filter(result => result.decision === 'FAIL').length,
      outcomes: Object.fromEntries(OUTCOMES.map(outcome => [outcome, receipts.filter(receipt => receipt.outcome === outcome).length]))
    },
    receipts,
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
      process.stdout.write('node slot-receipt-ledger.cjs --input request.json [--output ledger.json]\n');
      return EXIT.GO;
    }
    const input = JSON.parse(fs.readFileSync(args.input, 'utf8'));
    const result = createSlotReceiptLedger(input);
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
  SCHEMA, EVENT_SCHEMA, EXIT, ZERO, OUTCOMES, MAX_COMMANDS,
  canonical, sha256, createSlotReceiptLedger, parseArgs, main
};
