'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createDispatchWindowLedger, EXIT, sha256, canonical } = require('./dispatch-window-ledger.cjs');

const open = (windowId, index, extra = {}) => ({
  action: 'OPEN', windowId, commandId: 'open-' + index, nowMs: 1000 + index, reason: 'operator-approved-window', ...extra
});
const close = (windowId, index, extra = {}) => ({
  action: 'CLOSE', windowId, commandId: 'close-' + index, nowMs: 2000 + index, reason: 'window-complete', ...extra
});

test('OPEN then CLOSE creates deterministic hash-chained lifecycle events', () => {
  const commands = [open('window-A', 1), close('window-A', 1)];
  const first = createDispatchWindowLedger({ commands });
  const second = createDispatchWindowLedger({ commands });
  assert.deepEqual(first, second);
  assert.equal(first.verdict, 'GO');
  assert.deepEqual(first.events.map(event => event.type), ['DISPATCH_WINDOW_OPENED', 'DISPATCH_WINDOW_CLOSED']);
  assert.equal(first.windows[0].status, 'CLOSED');
  assert.equal(first.windows[0].openedAtMs, 1001);
  assert.equal(first.windows[0].closedAtMs, 2001);
  for (let index = 0; index < first.events.length; index++) {
    const { eventHash, ...payload } = first.events[index];
    assert.equal(first.events[index].sequence, index + 1);
    assert.equal(first.events[index].previousHash, index ? first.events[index - 1].eventHash : '0'.repeat(64));
    assert.equal(eventHash, sha256(payload));
  }
});

test('exact command replay is idempotent and does not append a second event', () => {
  const first = open('window-A', 1);
  const result = createDispatchWindowLedger({ commands: [first, close('window-A', 1), first] });
  assert.equal(result.verdict, 'GO');
  assert.deepEqual(result.results.map(row => row.decision), ['GO', 'GO', 'IDEMPOTENT']);
  assert.equal(result.counts.events, 2);
  assert.equal(result.counts.idempotent, 1);
});

test('second active window is held until the first window closes', () => {
  const result = createDispatchWindowLedger({ commands: [
    open('window-A', 1),
    open('window-B', 2),
    close('window-A', 1),
    open('window-B', 3, { nowMs: 2002 })
  ] });
  assert.equal(result.verdict, 'HOLD');
  assert.equal(result.exitCode, EXIT.HOLD);
  assert.deepEqual(result.results.map(row => row.decision), ['GO', 'HOLD', 'GO', 'GO']);
  assert.equal(result.windows.find(row => row.windowId === 'window-B').status, 'OPEN');
});

test('close-before-open and reopening a closed window are held', () => {
  const result = createDispatchWindowLedger({ commands: [
    close('window-A', 1),
    open('window-A', 2, { nowMs: 2002 }),
    close('window-A', 2, { nowMs: 2003 }),
    open('window-A', 3, { nowMs: 2004 })
  ] });
  assert.equal(result.verdict, 'HOLD');
  assert.deepEqual(result.results.map(row => row.decision), ['HOLD', 'GO', 'GO', 'HOLD']);
  assert.equal(result.windows[0].status, 'CLOSED');
  assert.equal(result.counts.events, 2);
});

test('command ID reuse with a different payload and clock regression fail closed', () => {
  const first = open('window-A', 1);
  const result = createDispatchWindowLedger({ commands: [
    first,
    { ...first, windowId: 'window-B' },
    close('window-A', 1, { nowMs: 999 })
  ] });
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.exitCode, EXIT.FAIL);
  assert.equal(result.errors.includes('command_id_reused_open-1'), true);
  assert.equal(result.errors.includes('command_2_time_regressed'), true);
});

test('malformed input and command fields fail closed', () => {
  assert.equal(createDispatchWindowLedger(null).exitCode, EXIT.FAIL);
  const result = createDispatchWindowLedger({ commands: [
    { action: 'START', windowId: 'window-A', commandId: 'cmd-A', nowMs: 1 },
    open('bad id', 2)
  ] });
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.errors.length, 2);
});

test('10,000 windows open and close through the pure API with exact counts', () => {
  const commands = [];
  for (let index = 0; index < 10000; index++) {
    const id = 'window-' + String(index).padStart(5, '0');
    commands.push(open(id, index, { nowMs: index * 2 }));
    commands.push(close(id, index, { nowMs: index * 2 + 1 }));
  }
  const result = createDispatchWindowLedger({ commands });
  assert.equal(result.verdict, 'GO');
  assert.equal(result.exitCode, EXIT.GO);
  assert.equal(result.counts.commands, 20000);
  assert.equal(result.counts.windows, 10000);
  assert.equal(result.counts.opened, 10000);
  assert.equal(result.counts.closed, 10000);
  assert.equal(result.counts.open, 0);
  assert.equal(result.counts.events, 20000);
  assert.equal(result.events[19999].sequence, 20000);
  const { integrity, ...payload } = result;
  assert.equal(integrity.sha256, sha256(canonical(payload)));
  assert.equal(result.dispatchPerformed, false);
  assert.equal(result.dispatchAuthorized, false);
});

test('CLI executes 10,000-window GO and HOLD paths with asserted exit codes', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dispatch-window-'));
  try {
    const script = path.join(__dirname, 'dispatch-window-ledger.cjs');
    const input = path.join(directory, 'request.json');
    const commands = [];
    for (let index = 0; index < 10000; index++) {
      const id = 'window-' + String(index).padStart(5, '0');
      commands.push(open(id, index, { nowMs: index * 2 }));
      commands.push(close(id, index, { nowMs: index * 2 + 1 }));
    }
    fs.writeFileSync(input, JSON.stringify({ commands }));
    const go = spawnSync(process.execPath, [script, '--input', input], {
      encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
    });
    assert.equal(go.status, EXIT.GO);
    assert.equal(JSON.parse(go.stdout).counts.closed, 10000);

    const holdCommands = commands.slice(0, 19998);
    holdCommands.push(open('window-00000', 10000, { nowMs: 20000 }));
    fs.writeFileSync(input, JSON.stringify({ commands: holdCommands }));
    const hold = spawnSync(process.execPath, [script, '--input', input], {
      encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
    });
    assert.equal(hold.status, EXIT.HOLD);
    assert.equal(JSON.parse(hold.stdout).windows[0].status, 'CLOSED');

    assert.equal(spawnSync(process.execPath, [script], { encoding: 'utf8' }).status, EXIT.USAGE);
    assert.equal(spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' }).status, EXIT.GO);
    fs.writeFileSync(input, '{');
    assert.equal(spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8' }).status, EXIT.OPERATIONAL);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
