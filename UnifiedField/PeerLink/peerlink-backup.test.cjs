'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createBackup, verifyBackup, restoreBackup } = require('./peerlink-backup.cjs');
const { createPeerLinkHub } = require('./peerlink-hub.cjs');

const TOKEN = 'peerlink-backup-test-' + 'x'.repeat(40);

function snapshot(sequence, tasks = []) {
  const payload = {
    format: 'peerlink-snapshot',
    version: 2,
    sequence,
    pruned_tasks_total: 0,
    tasks
  };
  return Buffer.from(JSON.stringify({
    payload,
    sha256: crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex')
  }) + '\n');
}

function journalEvent(seq, kind = 'test_event') {
  return JSON.stringify({ at: new Date(0).toISOString(), seq, kind }) + '\n';
}

test('rotating backups verify snapshot and journal as one sequence-consistent pair', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'peerlink-backup-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const journalPath = path.join(root, 'live', 'events.jsonl');
  const snapshotPath = journalPath + '.snapshot.json';
  const backupDirectory = path.join(root, 'backups');
  fs.mkdirSync(path.dirname(journalPath), { recursive: true });
  fs.writeFileSync(snapshotPath, snapshot(4));
  fs.writeFileSync(journalPath, journalEvent(5) + journalEvent(6));
  const first = createBackup({ journalPath, snapshotPath, backupDirectory, maxBackups: 2 });
  assert.equal(first.ok, true);
  assert.equal(first.snapshot_sequence, 4);
  assert.equal(first.last_sequence, 6);
  assert.equal(first.journal_events, 2);
  assert.equal(verifyBackup(first.path).last_sequence, 6);

  const second = createBackup({ journalPath, snapshotPath, backupDirectory, maxBackups: 2 });
  const third = createBackup({ journalPath, snapshotPath, backupDirectory, maxBackups: 2 });
  assert.notEqual(second.backup_id, third.backup_id);
  const retained = fs.readdirSync(backupDirectory).filter(name => name.startsWith('backup-'));
  assert.equal(retained.length, 2);
  assert.equal(fs.existsSync(first.path), false);
  assert.equal(verifyBackup(third.path).ok, true);
});

test('backup verification detects snapshot and journal corruption', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'peerlink-backup-corrupt-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const journalPath = path.join(root, 'events.jsonl');
  const snapshotPath = journalPath + '.snapshot.json';
  fs.writeFileSync(snapshotPath, snapshot(2));
  fs.writeFileSync(journalPath, journalEvent(3));
  const backup = createBackup({ journalPath, snapshotPath, backupDirectory: path.join(root, 'backups') });
  fs.appendFileSync(path.join(backup.path, 'peerlink-events.jsonl'), '{"bad":true}\n');
  assert.throws(() => verifyBackup(backup.path), /checksum or size mismatch/);
});

test('restore writes a verified pair into a new directory and never overwrites live state', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'peerlink-backup-restore-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const journalPath = path.join(root, 'events.jsonl');
  const snapshotPath = journalPath + '.snapshot.json';
  fs.writeFileSync(snapshotPath, snapshot(10));
  fs.writeFileSync(journalPath, journalEvent(11));
  const backup = createBackup({ journalPath, snapshotPath, backupDirectory: path.join(root, 'backups') });
  const restored = restoreBackup({
    backupPath: backup.path,
    targetDirectory: path.join(root, 'restored-state')
  });
  assert.equal(restored.ok, true);
  assert.equal(fs.existsSync(restored.snapshot_path), true);
  assert.equal(fs.existsSync(restored.journal_path), true);
  assert.equal(verifyBackupPairForTest(restored.snapshot_path, restored.journal_path), 11);

  const protectedDirectory = path.join(root, 'existing-state');
  fs.mkdirSync(protectedDirectory);
  fs.writeFileSync(path.join(protectedDirectory, 'keep.txt'), 'do not overwrite');
  assert.throws(() => restoreBackup({ backupPath: backup.path, targetDirectory: protectedDirectory }), /never overwritten/);
  assert.equal(fs.readFileSync(path.join(protectedDirectory, 'keep.txt'), 'utf8'), 'do not overwrite');
});

function verifyBackupPairForTest(snapshotPath, journalPath) {
  const envelope = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  const lines = fs.readFileSync(journalPath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
  return lines.length ? JSON.parse(lines[lines.length - 1]).seq : envelope.payload.sequence;
}

test('authenticated backup endpoint creates and verifies a restorable coordinator recovery point', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'peerlink-backup-hub-'));
  const journalPath = path.join(root, 'live', 'events.jsonl');
  const backupDirectory = path.join(root, 'backups');
  const hub = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath,
    backup: { directory: backupDirectory, maxBackups: 3 }
  });
  const address = await hub.listen();
  const base = 'http://127.0.0.1:' + address.port + '/';
  t.after(async () => {
    await hub.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const request = (route, token = TOKEN, body = {}) => fetch(new URL(route, base), {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  async function register(peerId, nonce) {
    const response = await request('/v1/peers/register', TOKEN, {
      protocol_version: 2, peer_id: peerId, client_nonce: nonce.repeat(32),
      capabilities: ['inference.chat']
    });
    assert.equal(response.status, 200);
    return (await response.json()).session_token;
  }
  const workerA = await register('backup-drill-worker-a', 'A');
  const workerB = await register('backup-drill-worker-b', 'B');
  const completedTask = {
    task_id: 'backup-drill-completed',
    idempotency_key: 'backup-drill-completed-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'completed before backup' }] }
  };
  const leasedTask = {
    task_id: 'backup-drill-leased',
    idempotency_key: 'backup-drill-leased-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'leased during backup' }] }
  };
  assert.equal((await request('/v1/tasks', TOKEN, { task: completedTask })).status, 202);
  assert.equal((await request('/v1/tasks', TOKEN, { task: leasedTask })).status, 202);
  const claimA = await (await request('/v1/peers/poll', workerA, { peer_id: 'backup-drill-worker-a' })).json();
  const claimB = await (await request('/v1/peers/poll', workerB, { peer_id: 'backup-drill-worker-b' })).json();
  assert.equal(claimA.task.task_id, completedTask.task_id);
  assert.equal(claimB.task.task_id, leasedTask.task_id);
  assert.equal((await request('/v1/peers/result', workerA, {
    peer_id: 'backup-drill-worker-a', task_id: completedTask.task_id,
    fence_token: claimA.fence_token, ok: true, result: { answer: 'persisted result' }
  })).status, 200);

  const denied = await request('/v1/admin/backup', 'worker-session-token');
  assert.equal(denied.status, 401);
  const created = await request('/v1/admin/backup');
  assert.equal(created.status, 201);
  const backup = await created.json();
  assert.equal(backup.ok, true);
  assert.equal(backup.snapshot_tasks, 2);
  assert.equal(backup.journal_events, 0);

  const verified = await request('/v1/admin/backup/verify', TOKEN, { backup_id: backup.backup_id });
  assert.equal(verified.status, 200);
  assert.equal((await verified.json()).last_sequence, backup.last_sequence);

  const restored = restoreBackup({
    backupPath: path.join(backupDirectory, backup.backup_id),
    targetDirectory: path.join(root, 'drill-restore')
  });
  const recoveredHub = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0,
    journalPath: restored.journal_path,
    snapshotPath: restored.snapshot_path,
    backup: { directory: path.join(root, 'restored-backups') }
  });
  const recoveredAddress = await recoveredHub.listen();
  t.after(async () => recoveredHub.close());
  async function readRecovered(taskId) {
    const response = await fetch(
      'http://127.0.0.1:' + recoveredAddress.port + '/v1/tasks/' + taskId,
      { headers: { authorization: 'Bearer ' + TOKEN } }
    );
    assert.equal(response.status, 200);
    return (await response.json()).task;
  }
  const completedRecovered = await readRecovered(completedTask.task_id);
  assert.equal(completedRecovered.status, 'COMPLETED');
  assert.deepEqual(completedRecovered.result, { answer: 'persisted result' });
  const leasedRecovered = await readRecovered(leasedTask.task_id);
  assert.equal(leasedRecovered.status, 'QUEUED');
  assert.equal(leasedRecovered.fence_token, claimB.fence_token);
});
