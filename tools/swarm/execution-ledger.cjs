'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const GENESIS = '0'.repeat(64);
const EXIT = Object.freeze({ OK: 0, OPERATIONAL: 1, USAGE: 2, INTEGRITY: 3, INCOMPLETE: 4, INFERENCE: 5 });

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
function digest(value) {
  return crypto.createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}
function fail(message, code = EXIT.USAGE) {
  const error = new Error(message);
  error.exitCode = code;
  throw error;
}
function readState(file) {
  if (!fs.existsSync(file)) return { entries: [], summary: emptySummary(), head: GENESIS };
  const raw = fs.readFileSync(file, 'utf8');
  if (!raw) return { entries: [], summary: emptySummary(), head: GENESIS };
  if (!raw.endsWith('\n')) fail('Ledger must end with a newline; partial append detected', EXIT.INTEGRITY);
  const lines = raw.slice(0, -1).split('\n');
  const entries = [];
  const state = { summary: emptySummary(), dots: new Set(), inferences: new Map(), head: GENESIS };
  for (let i = 0; i < lines.length; i++) {
    let entry;
    try { entry = JSON.parse(lines[i]); } catch { fail(`Invalid JSON at ledger line ${i + 1}`, EXIT.INTEGRITY); }
    verifyEntry(entry, i + 1, state);
    entries.push(entry);
  }
  return { entries, summary: state.summary, head: state.head, dots: state.dots, inferences: state.inferences };
}
function emptySummary() {
  return { entries: 0, dotsProcessed: 0, inferenceAttempts: 0, inferenceSuccesses: 0, inferenceFailures: 0, inferenceAssignments: 0 };
}
function verifyEntry(entry, expectedSeq, state) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) fail(`Invalid entry at sequence ${expectedSeq}`, EXIT.INTEGRITY);
  const { hash, ...body } = entry;
  if (entry.seq !== expectedSeq || entry.prevHash !== state.head || typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) {
    fail(`Sequence or chain link mismatch at sequence ${expectedSeq}`, EXIT.INTEGRITY);
  }
  if (hash !== digest(body)) fail(`Digest mismatch at sequence ${expectedSeq}`, EXIT.INTEGRITY);
  if (typeof entry.timestamp !== 'string' || Number.isNaN(Date.parse(entry.timestamp))) fail(`Invalid timestamp at sequence ${expectedSeq}`, EXIT.INTEGRITY);
  applyEvent(entry.event, state, EXIT.INTEGRITY);
  state.summary.entries++;
  state.head = hash;
}
function applyEvent(event, state, code = EXIT.USAGE) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) fail('Event must be an object', code);
  if (event.type === 'dot') {
    if (typeof event.dotId !== 'string' || !event.dotId.trim() || state.dots.has(event.dotId)) fail('Dot event requires a unique non-empty dotId', code);
    state.dots.add(event.dotId);
    state.summary.dotsProcessed++;
    return;
  }
  if (event.type === 'inference') {
    if (typeof event.inferenceId !== 'string' || !event.inferenceId.trim() || state.inferences.has(event.inferenceId)) fail('Inference event requires a unique inferenceId', code);
    if (event.outcome !== 'success' && event.outcome !== 'failure') fail('Inference outcome must be success or failure', code);
    if (typeof event.provider !== 'string' || !event.provider.trim()) fail('Inference provider must be explicit', code);
    state.inferences.set(event.inferenceId, event.outcome);
    state.summary.inferenceAttempts++;
    if (event.outcome === 'success') state.summary.inferenceSuccesses++;
    else state.summary.inferenceFailures++;
    return;
  }
  if (event.type === 'assignment') {
    if (typeof event.inferenceId !== 'string' || state.inferences.get(event.inferenceId) !== 'success') fail('Assignment must reference a previously successful inference', code);
    if (typeof event.dotId !== 'string' || !state.dots.has(event.dotId)) fail('Assignment must reference a previously processed dot', code);
    state.summary.inferenceAssignments++;
    return;
  }
  fail('Unsupported event type; expected dot, inference, or assignment', code);
}
function verifyLedger(file) {
  const state = readState(file);
  return { valid: true, head: state.head, ...state.summary };
}
function appendMany(file, events, options = {}) {
  if (!Array.isArray(events) || events.length === 0) fail('At least one event is required');
  const absolute = path.resolve(file);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  const lock = absolute + '.lock';
  let lockFd;
  let ownsLock = false;
  try {
    try { lockFd = fs.openSync(lock, 'wx', 0o600); ownsLock = true; }
    catch { fail('Ledger is locked by another writer', EXIT.OPERATIONAL); }
    const state = readState(absolute);
    const staged = [];
    let seq = state.summary.entries;
    let prevHash = state.head;
    const working = {
      summary: { ...state.summary },
      dots: new Set(state.dots || []),
      inferences: new Map(state.inferences || []),
      head: state.head
    };
    for (const event of events) {
      applyEvent(event, working);
      const body = {
        seq: ++seq,
        timestamp: (options.clock ? options.clock() : new Date()).toISOString(),
        prevHash,
        event
      };
      const hash = digest(body);
      staged.push({ ...body, hash });
      prevHash = hash;
      working.head = hash;
      working.summary.entries++;
    }
    const payload = staged.map(item => JSON.stringify(item)).join('\n') + '\n';
    fs.appendFileSync(absolute, payload, { encoding: 'utf8', flag: 'a' });
    return { appended: staged.length, firstSeq: staged[0].seq, lastSeq: staged[staged.length - 1].seq, head: prevHash };
  } finally {
    if (lockFd !== undefined) fs.closeSync(lockFd);
    if (ownsLock) { try { fs.unlinkSync(lock); } catch {} }
  }
}
function summaryExit(summary, options) {
  if (options.expectDots !== undefined && summary.dotsProcessed !== options.expectDots) return EXIT.INCOMPLETE;
  if (options.requireInference && (summary.inferenceAttempts === 0 || summary.inferenceFailures > 0)) return EXIT.INFERENCE;
  return EXIT.OK;
}
function main(argv) {
  const [command, file, ...rest] = argv;
  if (!command || !file || !['append', 'verify', 'summary'].includes(command)) fail('Usage: execution-ledger.cjs <append|verify|summary> <ledger.jsonl> [event-json|--expect-dots N|--require-inference]', EXIT.USAGE);
  if (command === 'append') {
    if (rest.length !== 1) fail('append requires exactly one JSON event argument', EXIT.USAGE);
    let event;
    try { event = JSON.parse(rest[0]); } catch { fail('Event argument is not valid JSON', EXIT.USAGE); }
    const result = appendMany(file, [event]);
    process.stdout.write(JSON.stringify(result) + '\n');
    return EXIT.OK;
  }
  const options = { requireInference: false };
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--require-inference') options.requireInference = true;
    else if (rest[i] === '--expect-dots' && /^\d+$/.test(rest[i + 1] || '')) options.expectDots = Number(rest[++i]);
    else fail('Unknown or invalid summary option', EXIT.USAGE);
  }
  const result = verifyLedger(file);
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  return summaryExit(result, options);
}
if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    process.exitCode = Number.isInteger(error.exitCode) ? error.exitCode : EXIT.OPERATIONAL;
  }
}
module.exports = { GENESIS, EXIT, canonical, digest, appendMany, verifyLedger, summaryExit };
