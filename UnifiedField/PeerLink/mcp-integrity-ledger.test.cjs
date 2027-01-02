'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { createIntegrityLedger, canonical } = require('./mcp-integrity-ledger.cjs');

const KEY = Buffer.alloc(32, 0x5a);

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-integrity-ledger-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test('integrity ledger initializes, chains, and verifies sequential events', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  assert.deepEqual(ledger.status(), { verified: true, sequence: 0, headHash: '0'.repeat(64) });
  ledger.append('runtime.started', { pid: 10, mode: 'test' });
  const first = ledger.status();
  ledger.append('tool.call', { name: 'read_file', outcome: 'success' });
  const second = ledger.verify();
  assert.equal(second.sequence, 2);
  assert.notEqual(second.headHash, first.headHash);
});

test('integrity ledger rejects modified event payloads', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  ledger.append('runtime.started', { pid: 10 });
  const lines = fs.readFileSync(ledger.chainPath, 'utf8').trimEnd().split('\n');
  const record = JSON.parse(lines[0]);
  record.details.pid = 999;
  lines[0] = JSON.stringify(record);
  fs.writeFileSync(ledger.chainPath, lines.join('\n') + '\n');
  assert.throws(() => createIntegrityLedger({ directory, key: KEY }), /integrity_chain_authentication_failed/);
});

test('integrity ledger rejects chain truncation and rollback', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  ledger.append('runtime.started', { pid: 10 });
  ledger.append('tool.call', { name: 'write_file' });
  const lines = fs.readFileSync(ledger.chainPath, 'utf8').trimEnd().split('\n');
  fs.writeFileSync(ledger.chainPath, lines[0] + '\n');
  assert.throws(() => createIntegrityLedger({ directory, key: KEY }), /integrity_chain_rollback_or_anchor_mismatch/);
});

test('integrity ledger rejects wrong keys and malformed anchors', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  ledger.append('runtime.started', { pid: 10 });
  assert.throws(() => createIntegrityLedger({ directory, key: Buffer.alloc(32, 0x6b) }), /integrity_chain_authentication_failed|integrity_anchor_authentication_failed/);
  fs.writeFileSync(ledger.anchorPath, '{"schema":"bad"}\n');
  assert.throws(() => createIntegrityLedger({ directory, key: KEY }), /integrity_anchor_authentication_failed/);
});

test('integrity ledger recovers a crash after durable append but before anchor advance', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  ledger.append('runtime.started', { pid: 10 });
  const anchor = fs.readFileSync(ledger.anchorPath, 'utf8');
  ledger.append('tool.call', { name: 'read_file' });
  fs.writeFileSync(ledger.anchorPath, anchor);
  const recovered = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  assert.equal(recovered.status().sequence, 2);
  assert.equal(recovered.verify().sequence, 2);
});

test('integrity ledger rejects missing half of chain-anchor pair and unsafe files', t => {
  const directory = fixture(t);
  const ledger = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  ledger.append('runtime.started', { pid: 10 });
  fs.unlinkSync(ledger.chainPath);
  assert.throws(() => createIntegrityLedger({ directory, key: KEY }), /integrity_chain_anchor_pair_missing/);
  assert.throws(() => createIntegrityLedger({ directory, key: Buffer.alloc(8) }), /integrity_key_too_short/);
});

test('missing chain is recovered from an authenticated surviving anchor without changing its hash', t => {
  const directory = fixture(t);
  const chainPath = path.join(directory, 'mcp-integrity-chain.jsonl');
  const anchorPath = path.join(directory, 'mcp-integrity-anchor.json');
  const headHash = 'd71a6930db4827e7b0d04bb23728681e68e1feee9d343cd42135d05ee7bc65e4';
  const sequence = 37;
  const derivedKey = crypto.createHmac('sha256', KEY).update('heavenzfire:mcp:integrity-chain:v1').digest();
  const payload = canonical({ schema: 'heavenzfire.mcp.integrity-anchor.v1', sequence, headHash });
  const mac = crypto.createHmac('sha256', derivedKey).update(payload).digest('hex');
  const anchorBefore = JSON.stringify({ schema: 'heavenzfire.mcp.integrity-anchor.v1', sequence, headHash, mac }) + '\n';
  fs.writeFileSync(anchorPath, anchorBefore);
  assert.throws(() => createIntegrityLedger({ directory, key: KEY, allowRecovery: false }), /recovery_requires_authentication/);
  const recovered = createIntegrityLedger({ directory, key: KEY, allowRecovery: true });
  assert.equal(recovered.status().sequence, sequence);
  assert.equal(recovered.status().headHash, headHash);
  assert.equal(fs.readFileSync(anchorPath, 'utf8'), anchorBefore);
  assert.equal(fs.readFileSync(chainPath, 'utf8'), '');
  recovered.append('tool.call', { name: 'post_recovery' });
  assert.equal(recovered.verify().sequence, sequence + 1);
  assert.equal(recovered.verify().headHash, JSON.parse(fs.readFileSync(anchorPath, 'utf8')).headHash);
});

test('missing anchor is recreated only after authenticating the surviving chain', t => {
  const directory = fixture(t);
  const initial = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  initial.append('runtime.started', { pid: 42 });
  const headBefore = initial.status().headHash;
  fs.unlinkSync(initial.anchorPath);
  assert.throws(() => createIntegrityLedger({ directory, key: KEY, allowRecovery: false }), /recovery_requires_authentication/);
  const recovered = createIntegrityLedger({ directory, key: KEY, allowRecovery: true });
  assert.equal(recovered.status().headHash, headBefore);
  const anchor = JSON.parse(fs.readFileSync(recovered.anchorPath, 'utf8'));
  assert.equal(anchor.headHash, headBefore);
  assert.equal(anchor.sequence, 1);
});

test('both missing integrity files are not silently reinitialized during recovery', t => {
  const directory = fixture(t);
  const initial = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  fs.unlinkSync(initial.chainPath);
  fs.unlinkSync(initial.anchorPath);
  assert.throws(() => createIntegrityLedger({ directory, key: KEY, allowRecovery: true }), /integrity_chain_anchor_pair_missing/);
});

test('authenticated recovery rejects an invalid surviving anchor and a wrong key', t => {
  const directory = fixture(t);
  const initial = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  fs.unlinkSync(initial.chainPath);
  fs.writeFileSync(initial.anchorPath, JSON.stringify({ schema: 'bad', sequence: 0, headHash: '0'.repeat(64), mac: '0'.repeat(64) }));
  assert.throws(() => createIntegrityLedger({ directory, key: KEY, allowRecovery: true }), /integrity_chain_recovery_requires_authenticated_backup/);
  assert.throws(() => createIntegrityLedger({ directory, key: Buffer.alloc(32, 0x6b), allowRecovery: true }), /integrity_anchor_authentication_failed|integrity_chain_recovery_requires_authenticated_backup/);
});

test('authenticated recovery does not rewrite an already-valid anchor', t => {
  const directory = fixture(t);
  const initial = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  initial.append('runtime.started', { pid: 77 });
  const before = fs.readFileSync(initial.anchorPath, 'utf8');
  const verified = createIntegrityLedger({ directory, key: KEY, allowRecovery: true });
  assert.deepEqual(verified.status(), initial.status());
  assert.equal(fs.readFileSync(verified.anchorPath, 'utf8'), before);
});

test('owner recovery quarantines a present-but-mismatched pair and restarts', t => {
  const directory = fixture(t);
  const initial = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  initial.append('runtime.started', { pid: 1 });
  // Corrupt the chain while keeping an authenticated anchor.
  fs.appendFileSync(initial.chainPath, '{"bogus":true}\n');
  assert.throws(() => createIntegrityLedger({ directory, key: KEY }), /integrity_/);
  const recovered = createIntegrityLedger({ directory, key: KEY, allowRecovery: true });
  assert.equal(recovered.status().verified, true);
  assert.ok(fs.readdirSync(directory).some(name => name.includes('.quarantine-')));
  const again = createIntegrityLedger({ directory, key: KEY });
  assert.equal(again.status().verified, true);
});


test('concurrent processes serialize stale-lock reclamation before appending', async t => {
  const directory = fixture(t);
  const deadOwner = spawn(process.execPath, ['-e', 'process.exit(0)'], { windowsHide: true, stdio: 'ignore' });
  const deadPid = deadOwner.pid;
  await new Promise((resolve, reject) => {
    deadOwner.once('error', reject);
    deadOwner.once('close', resolve);
  });
  const lockPath = path.join(directory, 'mcp-integrity.lock');
  fs.mkdirSync(lockPath);
  fs.writeFileSync(path.join(lockPath, 'owner.json'), JSON.stringify({ pid: deadPid, createdAt: Date.now() - 60000 }));
  const stale = new Date(Date.now() - 60000);
  fs.utimesSync(lockPath, stale, stale);

  const ledgerModule = path.join(__dirname, 'mcp-integrity-ledger.cjs');
  const workerSource = [
    "const { createIntegrityLedger } = require(" + JSON.stringify(ledgerModule) + ");",
    "const ledger = createIntegrityLedger({ directory: process.argv[1], key: Buffer.alloc(32, 0x5a), allowInitialize: true });",
    "ledger.append('race.stale_reclaim', { worker: Number(process.argv[2]) });"
  ].join("\n");
  const runWorker = worker => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', workerSource, directory, String(worker)], {
      windowsHide: true, stdio: ['ignore', 'ignore', 'pipe']
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error('stale-lock worker ' + worker + ' exited ' + code + ': ' + stderr)));
  });
  await Promise.all(Array.from({ length: 6 }, (_, worker) => runWorker(worker)));
  const verified = createIntegrityLedger({ directory, key: KEY });
  const records = fs.readFileSync(verified.chainPath, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(records.length, 6);
  assert.deepEqual(records.map(record => record.sequence), [1, 2, 3, 4, 5, 6]);
  assert.equal(new Set(records.map(record => record.sequence)).size, 6);
});

test('stale lock with malformed owner metadata is preserved and fails closed', t => {
  const directory = fixture(t);
  const lockPath = path.join(directory, 'mcp-integrity.lock');
  const ownerPath = path.join(lockPath, 'owner.json');
  fs.mkdirSync(lockPath);
  fs.writeFileSync(ownerPath, '{malformed');
  const stale = new Date(Date.now() - 60000);
  fs.utimesSync(lockPath, stale, stale);
  assert.throws(() => createIntegrityLedger({ directory, key: KEY, allowInitialize: true }), /integrity_lock_timeout/);
  assert.equal(fs.existsSync(lockPath), true);
  assert.equal(fs.readFileSync(ownerPath, 'utf8'), '{malformed');
});

test('cross-process appends serialize sequence assignment without duplicates', async t => {
  const directory = fixture(t);
  const initial = createIntegrityLedger({ directory, key: KEY, allowInitialize: true });
  initial.append('race.seed', { source: 'parent' });
  const ledgerModule = path.join(__dirname, 'mcp-integrity-ledger.cjs');
  const workerSource = [
    "const { createIntegrityLedger } = require(" + JSON.stringify(ledgerModule) + ");",
    "const ledger = createIntegrityLedger({ directory: process.argv[1], key: Buffer.alloc(32, 0x5a) });",
    "for (let i = 0; i < 8; i++) ledger.append('race.worker', { worker: Number(process.argv[2]), index: i });"
  ].join("\n");
  const runWorker = worker => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', workerSource, directory, String(worker)], {
      cwd: process.cwd(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error('worker ' + worker + ' exited ' + code + ': ' + stderr)));
  });
  await Promise.all(Array.from({ length: 6 }, (_, worker) => runWorker(worker)));
  const verified = createIntegrityLedger({ directory, key: KEY });
  const records = fs.readFileSync(verified.chainPath, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(records.length, 49);
  assert.deepEqual(records.map(record => record.sequence), Array.from({ length: 49 }, (_, index) => index + 1));
  assert.equal(new Set(records.map(record => record.sequence)).size, records.length);
  assert.equal(verified.verify().sequence, 49);
});
