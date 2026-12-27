'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createTaskLedger } = require('./task-ledger.cjs');

test('save repairs a torn tail before appending and preserves the prior failure', () => {
  const filePath = path.join(__dirname, '.task-ledger-recovery-' + process.pid + '.jsonl');
  try {
    const ledger = createTaskLedger({ filePath });
    ledger.save({ id: 'failed-task', state: 'failed', error: 'worker_failed' });
    fs.appendFileSync(filePath, '{"v":1,"task":');

    ledger.save({ id: 'next-task', state: 'proposed' });

    assert.deepEqual(ledger.load(), [
      { id: 'failed-task', state: 'failed', error: 'worker_failed' },
      { id: 'next-task', state: 'proposed' }
    ]);
    assert.ok(fs.readFileSync(filePath, 'utf8').endsWith('\n'));
  } finally {
    fs.rmSync(filePath, { force: true });
    fs.rmSync(filePath + '.lock', { force: true });
  }
});
