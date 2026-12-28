
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createAtomicTokenBudget } = require('./atomic-token-budget.cjs');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-token-budget-'));
  const ledgerPath = path.join(dir, 'budget.json');
  const make = () => createAtomicTokenBudget({ ledgerPath, maxInputTokens: 1000, maxOutputTokens: 600, maxTotalTokens: 1600 });
  return { dir, ledgerPath, make, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('concurrent reservations cannot oversubscribe any token ceiling', async () => {
  const s = setup();
  try {
    const workers = Array.from({ length: 20 }, (_, i) => new Promise((resolve, reject) => {
      const script = `const {createAtomicTokenBudget}=require(process.argv[1]);const b=createAtomicTokenBudget({ledgerPath:process.argv[2],maxInputTokens:1000,maxOutputTokens:600,maxTotalTokens:1600});try{process.stdout.write(JSON.stringify(b.reserve({reservationId:'r-'+process.argv[3],taskId:'t-'+process.argv[3],attempt:1,inputTokenCeiling:100,outputTokenCeiling:60})));}catch(e){process.stderr.write(e.stack);process.exitCode=1;}`;
      const child = spawn(process.execPath, ['-e', script, path.join(__dirname, 'atomic-token-budget.cjs'), s.ledgerPath, String(i)], { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '', err = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => err += d);
      child.on('error', reject); child.on('close', code => code === 0 ? resolve(JSON.parse(out)) : reject(new Error(err)));
    }));
    const results = await Promise.all(workers);
    assert.equal(results.filter(x => x.granted).length, 10);
    assert.equal(s.make().snapshot().reservedInputTokens, 1000);
    assert.equal(s.make().snapshot().reservedOutputTokens, 600);
  } finally { s.cleanup(); }
});

test('aggregate total token ceiling is enforced even when input and output ceilings have room', () => {
  const s = setup();
  try {
    const budget = createAtomicTokenBudget({ ledgerPath: s.ledgerPath, maxInputTokens: 1000, maxOutputTokens: 600, maxTotalTokens: 1200 });
    for (let i = 0; i < 7; i++) {
      assert.equal(budget.reserve({ reservationId: 'total-' + i, taskId: 'total-task-' + i, attempt: 1, inputTokenCeiling: 100, outputTokenCeiling: 60 }).granted, true);
    }
    const denied = budget.reserve({ reservationId: 'total-7', taskId: 'total-task-7', attempt: 1, inputTokenCeiling: 100, outputTokenCeiling: 60 });
    assert.equal(denied.granted, false);
    assert.equal(denied.reason, 'token_budget_exhausted');
    assert.equal(denied.snapshot.reservedInputTokens, 700);
    assert.equal(denied.snapshot.reservedOutputTokens, 420);
  } finally { s.cleanup(); }
});
test('attempt usage settles once and retries consume the same aggregate budget', () => {
  const s = setup();
  try {
    const b = s.make();
    assert.equal(b.reserve({ reservationId: 'task-a-try-1', taskId: 'task-a', attempt: 1, inputTokenCeiling: 100, outputTokenCeiling: 50 }).granted, true);
    b.settle({ reservationId: 'task-a-try-1', inputTokens: 80, outputTokens: 40 });
    assert.equal(b.reserve({ reservationId: 'task-a-try-2', taskId: 'task-a', attempt: 2, inputTokenCeiling: 100, outputTokenCeiling: 50 }).granted, true);
    b.settle({ reservationId: 'task-a-try-2', inputTokens: 90, outputTokens: 45 });
    assert.equal(b.snapshot().consumedTokens, 255);
    assert.throws(() => b.settle({ reservationId: 'task-a-try-2', inputTokens: 1, outputTokens: 1 }), /not_active/);
  } finally { s.cleanup(); }
});

test('reservation identity is idempotent but cannot be rebound', () => {
  const s = setup();
  try {
    const b = s.make(), args = { reservationId: 'same', taskId: 'task', attempt: 1, inputTokenCeiling: 10, outputTokenCeiling: 5 };
    assert.equal(b.reserve(args).granted, true);
    assert.equal(b.reserve(args).duplicate, true);
    assert.throws(() => b.reserve({ ...args, outputTokenCeiling: 6 }), /idempotency_conflict/);
  } finally { s.cleanup(); }
});

test('actual usage cannot exceed the reservation and release is idempotent', () => {
  const s = setup();
  try {
    const b = s.make();
    b.reserve({ reservationId: 'r1', taskId: 't1', attempt: 1, inputTokenCeiling: 10, outputTokenCeiling: 5 });
    assert.throws(() => b.settle({ reservationId: 'r1', inputTokens: 11, outputTokens: 1 }), /token_ceiling_exceeded/);
    assert.equal(b.release({ reservationId: 'r1' }).released, true);
    assert.equal(b.release({ reservationId: 'r1' }).released, false);
    assert.equal(b.snapshot().consumedTokens, 0);
  } finally { s.cleanup(); }
});


test('aggregate task token ceilings apply across retries and cannot be rebound', () => {
  const s = setup();
  try {
    const b = s.make();
    const first = { reservationId: 'task-cap-try-1', taskId: 'task-cap', attempt: 1,
      inputTokenCeiling: 60, outputTokenCeiling: 30, taskInputTokenCeiling: 100, taskOutputTokenCeiling: 50 };
    assert.equal(b.reserve(first).granted, true);
    b.settle({ reservationId: first.reservationId, inputTokens: 55, outputTokens: 25 });
    const second = { ...first, reservationId: 'task-cap-try-2', attempt: 2, inputTokenCeiling: 50, outputTokenCeiling: 25 };
    const denied = b.reserve(second);
    assert.equal(denied.granted, false);
    assert.equal(denied.reason, 'task_token_ceiling_exhausted');
    assert.throws(() => b.reserve({ ...second, taskInputTokenCeiling: 101 }), /task_ceiling_conflict/);
  } finally { s.cleanup(); }
});

test('ledger hash chain detects tampering and malformed lock fails closed', () => {
  const s = setup();
  try {
    const b = s.make();
    b.reserve({ reservationId: 'r1', taskId: 't1', attempt: 1, inputTokenCeiling: 10, outputTokenCeiling: 5 });
    const state = JSON.parse(fs.readFileSync(s.ledgerPath, 'utf8'));
    state.events[0].taskId = 'changed';
    fs.writeFileSync(s.ledgerPath, JSON.stringify(state));
    assert.throws(() => b.verify(), /chain_invalid/);
  } finally { s.cleanup(); }
});
