'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { TransactionalStore } = require('./transactional-store.cjs');
const { DotQueue, makeDot } = require('./dots.cjs');
const { PermanentInstanceRegistry } = require('./permanent-instances.cjs');
const { generateIdentity, IdentityRegistry } = require('./identity.cjs');
const { InferenceLedger } = require('./inference-ledger.cjs');
const { sha256 } = require('../NativeCore/canonical.cjs');

function tempStoreDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'hf-transactional-')); }
function child(code, args = [], options = {}) {
  return spawnSync(process.execPath, ['-e', code, ...args], { encoding: 'utf8', timeout: options.timeout || 30000, env: { ...process.env, ...(options.env || {}) } });
}

test('WAL commits are durable, idempotent, checksummed and recover after restart', () => {
  const dir = tempStoreDir(), file = path.join(dir, 'state');
  try {
    const store = new TransactionalStore(file, { compactEvery: 0 });
    const first = store.commit([{ type: 'set', key: 'a', value: { n: 1 } }], { txid: 'stable-tx' });
    const duplicate = store.commit([{ type: 'set', key: 'a', value: { n: 1 } }], { txid: 'stable-tx' });
    assert.equal(first.sequence, 1); assert.equal(duplicate.duplicate, true);
    assert.deepEqual(new TransactionalStore(file).get('a'), { n: 1 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('torn final WAL record is truncated and prior committed state survives', () => {
  const dir = tempStoreDir(), file = path.join(dir, 'state');
  try {
    const store = new TransactionalStore(file, { compactEvery: 0 });
    store.commit([{ type: 'set', key: 'durable', value: true }], { txid: 'durable' });
    fs.appendFileSync(file + '.wal', '{"version":1,"type":"prepare"');
    const recovered = new TransactionalStore(file, { compactEvery: 0 });
    assert.equal(recovered.get('durable'), true);
    assert.equal(fs.readFileSync(file + '.wal', 'utf8').endsWith('\n'), true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('SIGKILL crash matrix preserves committed transactions and drops uncommitted prepares', async () => {
  const stages = ['beforeJournalAppend', 'afterAppendBeforeFsync', 'afterFsyncBeforeSnapshotRename', 'duringCompaction'];
  let iterations = 0;
  const recoveryDurations = [];
  for (const stage of stages) {
    for (let i = 0; i < 3; i++) {
      const dir = tempStoreDir(), file = path.join(dir, 'state');
      try {
        new TransactionalStore(file, { compactEvery: 1 }).commit([{ type: 'set', key: 'baseline', value: true }], { txid: 'baseline' });
        const code = 'const {TransactionalStore}=require(' + JSON.stringify(require.resolve('./transactional-store.cjs')) + ');' +
          'const s=new TransactionalStore(' + JSON.stringify(file) + ',{compactEvery:1,faultInjector:(p)=>{if(p===process.env.CRASH_STAGE)process.kill(process.pid,"SIGKILL")}});' +
          's.commit([{type:"set",key:"crash-tx",value:{stage:process.env.CRASH_STAGE}}],{txid:"crash-tx"});';
        const result = child(code, [], { env: { CRASH_STAGE: stage } });
        assert.equal(result.signal, 'SIGKILL', stage + ': ' + result.stderr);
        const recoveryStarted = process.hrtime.bigint();
        const recovered = new TransactionalStore(file, { compactEvery: 0 });
        recoveryDurations.push(Number(process.hrtime.bigint() - recoveryStarted) / 1e6);
        assert.equal(recovered.get('baseline'), true);
        const value = recovered.get('crash-tx');
        const committed = stage === 'afterFsyncBeforeSnapshotRename' || stage === 'duringCompaction';
        assert.equal(value !== undefined, committed, stage + ' recovery classification');
        assert.equal(recovered.entries().filter(([key]) => key === 'crash-tx').length, committed ? 1 : 0);
        assert.equal(recovered.lastSequence, committed ? 2 : 1);
        iterations++;
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
  }
  assert.equal(iterations, 12);
  const mean = recoveryDurations.reduce((a, b) => a + b, 0) / recoveryDurations.length;
  console.log('CRASH_RECOVERY_PROOF ' + JSON.stringify({ iterations, stages, committedLoss: 0, duplicateCount: 0, meanRecoveryMs: Number(mean.toFixed(3)), maxRecoveryMs: Number(Math.max(...recoveryDurations).toFixed(3)) }));
});

test('concurrent child processes commit without loss, duplication, sequence collision or deadlock', async () => {
  const dir = tempStoreDir(), file = path.join(dir, 'state');
  const writers = 6, perWriter = 40, total = writers * perWriter;
  const started = process.hrtime.bigint();
  try {
    const code = 'const {TransactionalStore}=require(' + JSON.stringify(require.resolve('./transactional-store.cjs')) + ');' +
      'const s=new TransactionalStore(process.argv[1],{compactEvery:0,lockTimeoutMs:30000});' +
      'const w=Number(process.argv[2]),m=Number(process.argv[3]);' +
      'for(let i=0;i<m;i++){const tx="writer-"+w+"-"+i;s.commit([{type:"set",key:tx,value:{writer:w,index:i}}],{txid:tx});}' +
      'process.stdout.write("ok");';
    const children = Array.from({ length: writers }, (_, writer) => new Promise((resolve, reject) => {
      const p = spawn(process.execPath, ['-e', code, file, String(writer), String(perWriter)], { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '', err = ''; const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('writer timeout')); }, 60000);
      p.stdout.on('data', b => out += b); p.stderr.on('data', b => err += b);
      p.on('error', e => { clearTimeout(timer); reject(e); });
      p.on('close', (status, signal) => { clearTimeout(timer); if (status !== 0) reject(new Error('writer ' + writer + ' status=' + status + ' signal=' + signal + ' ' + err)); else resolve(out); });
    }));
    const outputs = await Promise.all(children);
    assert.equal(outputs.length, writers);
    const store = new TransactionalStore(file, { compactEvery: 0 });
    const entries = store.entries('writer-');
    assert.equal(entries.length, total);
    assert.equal(new Set(entries.map(([key]) => key)).size, total);
    const frames = fs.readFileSync(file + '.wal', 'utf8').trim().split('\n').map(JSON.parse);
    const sequences = frames.filter(x => x.type === 'commit').map(x => x.sequence);
    assert.equal(sequences.length, total);
    assert.equal(new Set(sequences).size, total);
    assert.deepEqual(sequences, Array.from({ length: total }, (_, i) => i + 1));
    assert.equal(store.lastSequence, total);
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
    const throughput = total / (elapsedMs / 1000);
    assert.ok(elapsedMs < 60000);
    assert.ok(throughput > 0);
    console.log('CONCURRENT_WRITER_PROOF ' + JSON.stringify({ writers, transactionsPerWriter: perWriter, committed: total, lost: 0, duplicates: 0, wallMs: Number(elapsedMs.toFixed(2)), throughputPerSecond: Number(throughput.toFixed(2)), sequenceRange: [sequences[0], sequences[sequences.length - 1]] }));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('DotQueue, PermanentInstance and identity revocation persist through the shared WAL store', () => {
  const dir = tempStoreDir(), file = path.join(dir, 'shared');
  try {
    const store = new TransactionalStore(file, { compactEvery: 2 });
    const queue = new DotQueue({ store });
    const dot = makeDot({ id: 'durable-dot', serviceId: 'svc', payload: { n: 1 } });
    queue.enqueue(dot); queue.claim(dot.id, 'worker', 10000); queue.run(dot.id); queue.finish(dot.id, { ok: true });
    const restartedQueue = new DotQueue({ store: new TransactionalStore(file) });
    assert.equal(restartedQueue.get(dot.id).state, 'COMMITTED');

    const instanceFile = path.join(dir, 'instances.json');
    const instances = new PermanentInstanceRegistry(instanceFile, { store });
    instances.create({ id: 'instance-1', serviceId: 'svc', name: 'persisted', stateSnapshot: { cursor: 7 } });
    const restartedInstances = new PermanentInstanceRegistry(instanceFile, { store: new TransactionalStore(file) });
    assert.deepEqual(restartedInstances.resume('instance-1').stateSnapshot, { cursor: 7 });

    const identity = generateIdentity('durable-owner');
    const registry = new IdentityRegistry({ store });
    registry.register({ approverId: identity.approverId, publicKeyPem: identity.publicKeyPem });
    registry.revoke(identity.approverId);
    const restartedRegistry = new IdentityRegistry({ store: new TransactionalStore(file) });
    assert.equal(restartedRegistry.isRevoked(identity.approverId), true);
    assert.equal(restartedRegistry.identities.has(identity.approverId), true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('inference ledger imports, appends idempotently, and survives restart with hash verification', () => {
  const dir = tempStoreDir(), ledgerPath = path.join(dir, 'inference-ledger.jsonl');
  try {
    const body = { model: 'GPT-6', purpose: 'durable-ledger test', tokens: 'unknown', costEquivalent: 'unknown', outcome: 'test', timestampUtc: '2026-12-29T06:00:00Z', timestampSemantics: 'test_recorded_at', linkedTask: 'test' };
    const receipt = { ...body, receiptHash: sha256(body) };
    const ledger = new InferenceLedger({ ledgerPath, storePath: path.join(dir, 'ledger-store') });
    assert.equal(ledger.append(receipt).duplicate, false);
    assert.equal(ledger.append(receipt).duplicate, true);
    const restarted = new InferenceLedger({ ledgerPath, storePath: path.join(dir, 'ledger-store') });
    assert.equal(restarted.list().length, 1);
    assert.equal(JSON.parse(fs.readFileSync(ledgerPath, 'utf8').trim()).receiptHash, receipt.receiptHash);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('journal and snapshot byte corruption fail loudly with checksum errors', () => {
  const dir = tempStoreDir();
  try {
    const snapshotFile = path.join(dir, 'snapshot-state');
    new TransactionalStore(snapshotFile, { compactEvery: 1 }).commit([{ type: 'set', key: 'x', value: 1 }], { txid: 'snapshot' });
    let bytes = fs.readFileSync(snapshotFile + '.snapshot');
    bytes[bytes.length - 3] = bytes[bytes.length - 3] === 48 ? 49 : 48;
    fs.writeFileSync(snapshotFile + '.snapshot', bytes);
    assert.throws(() => new TransactionalStore(snapshotFile), /STORE_SNAPSHOT_CHECKSUM_MISMATCH/);

    const walFile = path.join(dir, 'wal-state');
    new TransactionalStore(walFile, { compactEvery: 0 }).commit([{ type: 'set', key: 'x', value: 1 }], { txid: 'wal' });
    const lines = fs.readFileSync(walFile + '.wal', 'utf8').trimEnd().split('\n');
    const record = JSON.parse(lines[0]);
    record.checksum = (record.checksum[0] === '0' ? '1' : '0') + record.checksum.slice(1);
    lines[0] = JSON.stringify(record);
    fs.writeFileSync(walFile + '.wal', lines.join('\n') + '\n');
    assert.throws(() => new TransactionalStore(walFile), /STORE_WAL_CHECKSUM_MISMATCH/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});


test('stale lock owner is reaped and live lock acquisition times out within its bound', () => {
  const dir = tempStoreDir(), file = path.join(dir, 'lock-state'), lockPath = file + '.lock';
  try {
    fs.writeFileSync(lockPath, JSON.stringify({ pid: 2147483647, host: os.hostname(), createdMs: Date.now() - 60000, token: 'dead-owner' }));
    const recovered = new TransactionalStore(file, { lockTimeoutMs: 250, staleLockMs: 100 });
    assert.equal(recovered.lastSequence, 0);
    assert.equal(fs.existsSync(lockPath), false);

    fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, host: os.hostname(), createdMs: Date.now(), token: 'live-owner' }));
    const started = process.hrtime.bigint();
    assert.throws(() => new TransactionalStore(file, { lockTimeoutMs: 100, staleLockMs: 0 }), /STORE_LOCK_TIMEOUT/);
    const waitedMs = Number(process.hrtime.bigint() - started) / 1e6;
    assert.ok(waitedMs >= 90 && waitedMs < 1000, 'lock wait exceeded bounded timeout: ' + waitedMs);
    fs.unlinkSync(lockPath);
    console.log('LOCKFILE_PROOF ' + JSON.stringify({ staleOwnerRecovered: true, liveOwnerProtected: true, timeoutMs: Number(waitedMs.toFixed(2)) }));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
