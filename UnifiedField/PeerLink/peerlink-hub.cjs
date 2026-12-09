'use strict';

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createBackup, verifyBackup } = require('./peerlink-backup.cjs');
const {
  PROTOCOL_VERSION, send, readJson, bearerMatches, validPeerId, validNonce,
  validateCapabilities, validateResources, validateTask, isLoopback
} = require('./peerlink-protocol.cjs');

function createPeerLinkHub(options = {}) {
  const token = options.token || process.env.HF_PEERLINK_TOKEN;
  if (typeof token !== 'string' || token.length < 32) {
    throw new Error('HF_PEERLINK_TOKEN must contain at least 32 characters');
  }
  const host = options.host || process.env.HF_PEERLINK_HOST || '127.0.0.1';
  const port = Number(options.port ?? process.env.HF_PEERLINK_PORT ?? 18990);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('port must be 0..65535');
  const tls = options.tls || null;
  if (tls !== null) {
    const validTlsMaterial = value =>
      (typeof value === 'string' && value.length > 0) ||
      (Buffer.isBuffer(value) && value.length > 0);
    if (!tls || typeof tls !== 'object' ||
        !validTlsMaterial(tls.key) || !validTlsMaterial(tls.cert)) {
      throw new Error('TLS requires non-empty key and certificate');
    }
  }
  if (host !== '127.0.0.1' && host !== '::1' && host !== 'localhost' && !tls) {
    throw new Error('non-loopback hub binds require TLS key and certificate');
  }
  const journalPath = options.journalPath || process.env.HF_PEERLINK_JOURNAL ||
    path.join(process.cwd(), 'state', 'peerlink-events.jsonl');
  const snapshotPath = options.snapshotPath || process.env.HF_PEERLINK_SNAPSHOT || (journalPath + '.snapshot.json');
  const backupOptions = options.backup ?? {};
  if (!backupOptions || typeof backupOptions !== 'object' || Array.isArray(backupOptions)) {
    throw new Error('backup must be an object');
  }
  const backupDirectory = path.resolve(backupOptions.directory || process.env.HF_PEERLINK_BACKUP_DIR || (journalPath + '.backups'));
  const maxBackups = Number(backupOptions.maxBackups ?? process.env.HF_PEERLINK_BACKUP_COUNT ?? 5);
  const backupSigningKey = backupOptions.signingKey ?? process.env.HF_PEERLINK_BACKUP_SIGNING_KEY;
  const backupSigningKeyId = backupOptions.signingKeyId ?? process.env.HF_PEERLINK_BACKUP_KEY_ID ?? 'default';
  const backupRequireSignature = backupOptions.requireSignature === true || process.env.HF_PEERLINK_BACKUP_REQUIRE_SIGNATURE === '1';
  if (backupRequireSignature && (typeof backupSigningKey !== 'string' || Buffer.byteLength(backupSigningKey, 'utf8') < 32)) {
    throw new Error('backup signing key is required and must contain at least 32 bytes');
  }
  if (!Number.isSafeInteger(maxBackups) || maxBackups < 1 || maxBackups > 100) {
    throw new Error('backup.maxBackups must be an integer from 1 to 100');
  }
  if ([path.resolve(snapshotPath), path.resolve(journalPath)].includes(backupDirectory)) {
    throw new Error('backup.directory must differ from live state files');
  }
  if (path.resolve(snapshotPath) === path.resolve(journalPath)) throw new Error('snapshotPath must differ from journalPath');
  const leaseMs = Math.max(10000, Math.min(Number(options.leaseMs || 60000), 300000));
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const retentionOptions = options.retention ?? {};
  if (!retentionOptions || typeof retentionOptions !== 'object' || Array.isArray(retentionOptions)) {
    throw new Error('retention must be an object');
  }
  const terminalRetentionMs = Number(retentionOptions.terminalTtlMs ??
    process.env.HF_PEERLINK_TERMINAL_TTL_MS ?? 7 * 24 * 60 * 60 * 1000);
  const maxTerminalTasks = Number(retentionOptions.maxTerminalTasks ??
    process.env.HF_PEERLINK_MAX_TERMINAL_TASKS ?? 1000);
  const snapshotPolicy = options.snapshotPolicy ?? {};
  if (!snapshotPolicy || typeof snapshotPolicy !== 'object' || Array.isArray(snapshotPolicy)) {
    throw new Error('snapshotPolicy must be an object');
  }
  const snapshotEveryEvents = Number(snapshotPolicy.everyEvents ??
    process.env.HF_PEERLINK_SNAPSHOT_EVERY_EVENTS ?? 1000);
  const snapshotMaxJournalBytes = Number(snapshotPolicy.maxJournalBytes ??
    process.env.HF_PEERLINK_SNAPSHOT_MAX_JOURNAL_BYTES ?? 16 * 1024 * 1024);
  if (!Number.isSafeInteger(snapshotEveryEvents) || snapshotEveryEvents < 0 || snapshotEveryEvents > 1000000) {
    throw new Error('snapshotPolicy.everyEvents must be an integer from 0 to 1000000');
  }
  if (!Number.isSafeInteger(snapshotMaxJournalBytes) || snapshotMaxJournalBytes < 0 || snapshotMaxJournalBytes > 1024 * 1024 * 1024) {
    throw new Error('snapshotPolicy.maxJournalBytes must be an integer from 0 to 1073741824');
  }
  if (!Number.isSafeInteger(terminalRetentionMs) || terminalRetentionMs < 1 || terminalRetentionMs > 365 * 24 * 60 * 60 * 1000) {
    throw new Error('retention.terminalTtlMs must be an integer from 1 to 31536000000');
  }
  if (!Number.isSafeInteger(maxTerminalTasks) || maxTerminalTasks < 1 || maxTerminalTasks > 5000) {
    throw new Error('retention.maxTerminalTasks must be an integer from 1 to 5000');
  }
  const peers = new Map();
  const peerSessions = new Map();
  const leasedTasksByPeer = new Map();
  let activeLeaseCount = 0;
  const expiryHeap = [];
  const terminalHeap = [];
  let terminalTaskCount = 0;
  let prunedTasksTotal = 0;
  let automaticSnapshotsTotal = 0;
  let automaticSnapshotFailuresTotal = 0;
  let lastAutomaticSnapshotAt = null;
  let lastAutomaticSnapshotError = null;
  const tasks = new Map();
  const idempotency = new Map();
  const queue = [];
  let queueHead = 0;
  let closed = false;
  let journalEventCount = 0;
  let journalSequence = 0;
  let snapshotSequence = 0;
  let journalWriteFault = null;
  let recoveryDurationMs = 0;

  // validateTask currently allows only inference.chat. If task types expand,
  // replace this single FIFO with per-type queues before enabling new types.
  function compactQueue() {
    if (queueHead >= 64 && queueHead * 2 >= queue.length) {
      queue.splice(0, queueHead);
      queueHead = 0;
    }
  }

  function enqueueTask(taskId) {
    queue.push(taskId);
    compactQueue();
  }

  function peekNextQueuedTask(supported) {
    if (!supported.has('inference.chat')) return null;
    while (queueHead < queue.length) {
      const task = tasks.get(queue[queueHead]);
      if (!task || task.status !== 'QUEUED') {
        queueHead += 1;
        continue;
      }
      if (supported.has(task.type)) return task;
      return null;
    }
    compactQueue();
    return null;
  }

  function consumeQueuedTask(taskId) {
    if (queue[queueHead] !== taskId) throw new Error('peerlink_queue_head_mismatch');
    queueHead += 1;
    compactQueue();
  }

  fs.mkdirSync(path.dirname(journalPath), { recursive: true });
  function writeDurableFile(targetPath, contents) {
    const temporaryPath = targetPath + '.tmp-' + process.pid + '-' + crypto.randomBytes(8).toString('hex');
    const fd = fs.openSync(temporaryPath, 'wx', 0o600);
    try {
      const bytes = Buffer.from(contents, 'utf8');
      let offset = 0;
      while (offset < bytes.length) {
        offset += fs.writeSync(fd, bytes, offset, bytes.length - offset);
      }
      fs.fsyncSync(fd);
    } catch (error) {
      try { fs.closeSync(fd); } catch {}
      try { fs.unlinkSync(temporaryPath); } catch {}
      throw error;
    }
    fs.closeSync(fd);
    try {
      fs.renameSync(temporaryPath, targetPath);
      if (process.platform !== 'win32') {
        const directoryFd = fs.openSync(path.dirname(targetPath), 'r');
        try { fs.fsyncSync(directoryFd); } finally { fs.closeSync(directoryFd); }
      }
    } catch (error) {
      try { fs.unlinkSync(temporaryPath); } catch {}
      throw error;
    }
  }

  function append(event) {
    if (journalWriteFault) {
      const error = new Error('PeerLink journal state is uncertain after a failed rollback; restart required');
      error.status = 503;
      throw error;
    }
    ensureSnapshotBeforeAppend();
    const sequence = journalSequence + 1;
    const fd = fs.openSync(journalPath, 'a', 0o600);
    let originalSize;
    try {
      originalSize = fs.fstatSync(fd).size;
      const line = JSON.stringify({ at: new Date().toISOString(), seq: sequence, ...event }) + '\n';
      fs.writeSync(fd, line);
      fs.fsyncSync(fd);
      journalSequence = sequence;
      journalEventCount++;
    } catch (error) {
      if (originalSize !== undefined) {
        try {
          fs.ftruncateSync(fd, originalSize);
          fs.fsyncSync(fd);
        } catch (rollbackError) {
          journalWriteFault = rollbackError;
        }
      }
      throw error;
    } finally {
      try { fs.closeSync(fd); } catch {
        // Once fsync succeeds, a close error does not undo the durable append.
      }
    }
  }

  function isTerminal(task) {
    return task && (task.status === 'COMPLETED' || task.status === 'FAILED');
  }

  function terminalTimestamp(task) {
    const parsed = Date.parse(task.completed_at || task.created_at || '');
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function compareTerminal(a, b) {
    return a.completed_at - b.completed_at || a.task_id.localeCompare(b.task_id);
  }

  function terminalHeapPush(entry) {
    terminalHeap.push(entry);
    let index = terminalHeap.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (compareTerminal(terminalHeap[parent], entry) <= 0) break;
      terminalHeap[index] = terminalHeap[parent];
      index = parent;
    }
    terminalHeap[index] = entry;
  }

  function terminalHeapPop() {
    if (terminalHeap.length === 0) return null;
    const root = terminalHeap[0];
    const last = terminalHeap.pop();
    if (terminalHeap.length > 0) {
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        if (left >= terminalHeap.length) break;
        let child = left;
        if (right < terminalHeap.length && compareTerminal(terminalHeap[right], terminalHeap[left]) < 0) child = right;
        if (compareTerminal(terminalHeap[child], last) >= 0) break;
        terminalHeap[index] = terminalHeap[child];
        index = child;
      }
      terminalHeap[index] = last;
    }
    return root;
  }

  function rebuildTerminalIndex() {
    terminalHeap.length = 0;
    terminalTaskCount = 0;
    for (const task of tasks.values()) {
      if (!isTerminal(task)) continue;
      terminalHeapPush({ task_id: task.task_id, completed_at: terminalTimestamp(task) });
      terminalTaskCount += 1;
    }
  }

  function pruneTerminalTasks(at = now()) {
    let pruned = 0;
    while (terminalHeap.length > 0) {
      const oldest = terminalHeap[0];
      const task = tasks.get(oldest.task_id);
      if (!isTerminal(task)) {
        terminalHeapPop();
        continue;
      }
      const expired = oldest.completed_at > 0 && at - oldest.completed_at >= terminalRetentionMs;
      const overCapacity = terminalTaskCount > maxTerminalTasks;
      if (!expired && !overCapacity) break;
      const reason = expired ? 'ttl' : 'capacity';
      try {
        append({
          kind: 'task_pruned',
          task_id: task.task_id,
          idempotency_key: task.idempotency_key,
          pruned_at: new Date(at).toISOString(),
          reason
        });
      } catch (error) {
        error.status = 503;
        throw error;
      }
      terminalHeapPop();
      tasks.delete(task.task_id);
      if (idempotency.get(task.idempotency_key) === task.task_id) idempotency.delete(task.idempotency_key);
      terminalTaskCount -= 1;
      prunedTasksTotal += 1;
      pruned += 1;
    }
    return pruned;
  }

  function applyEvent(event) {
    if (event.kind === 'task_queued' && event.task) {
      tasks.set(event.task.task_id, { ...event.task, status: 'QUEUED', peer_id: null, lease_until: null, result: null });
      idempotency.set(event.task.idempotency_key, event.task.task_id);
    } else if (event.kind === 'task_claimed' && tasks.has(event.task_id)) {
      const task = tasks.get(event.task_id);
      task.status = 'QUEUED';
      task.fence_token = Number.isSafeInteger(event.fence_token) ? event.fence_token : (task.fence_token || 0);
      task.peer_id = null;
      task.lease_until = null;
    } else if (event.kind === 'task_requeued' && tasks.has(event.task_id)) {
      const task = tasks.get(event.task_id);
      task.status = 'QUEUED';
      task.peer_id = null;
      task.lease_until = null;
    } else if (event.kind === 'task_result' && tasks.has(event.task_id)) {
      const task = tasks.get(event.task_id);
      task.status = event.ok ? 'COMPLETED' : 'FAILED';
      task.fence_token = Number.isSafeInteger(event.fence_token) ? event.fence_token : (task.fence_token || 0);
      task.result = event.result || null;
      task.error = event.error || null;
      task.peer_id = event.peer_id || null;
      task.lease_until = null;
      task.completed_at = event.completed_at || null;
    } else if (event.kind === 'task_pruned') {
      const task = tasks.get(event.task_id);
      if (!task || task.idempotency_key !== event.idempotency_key) {
        throw new Error('PeerLink journal prune event does not match retained task state; refusing unsafe replay');
      }
      tasks.delete(event.task_id);
      if (idempotency.get(event.idempotency_key) === event.task_id) idempotency.delete(event.idempotency_key);
      prunedTasksTotal += 1;
    }
  }

  function restoreSnapshot() {
    if (!fs.existsSync(snapshotPath)) return false;
    let envelope;
    try { envelope = JSON.parse(fs.readFileSync(snapshotPath, 'utf8')); }
    catch { throw new Error('PeerLink snapshot is corrupt; refusing unsafe recovery'); }
    if (!envelope || typeof envelope !== 'object' || !envelope.payload ||
        typeof envelope.sha256 !== 'string') {
      throw new Error('PeerLink snapshot envelope is invalid; refusing unsafe recovery');
    }
    const digest = crypto.createHash('sha256').update(JSON.stringify(envelope.payload)).digest('hex');
    const supplied = Buffer.from(envelope.sha256, 'hex');
    const expected = Buffer.from(digest, 'hex');
    if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
      throw new Error('PeerLink snapshot checksum mismatch; refusing unsafe recovery');
    }
    const payload = envelope.payload;
    if (payload.format !== 'peerlink-snapshot' || ![1, 2].includes(payload.version) ||
        !Number.isSafeInteger(payload.sequence) || payload.sequence < 0 ||
        !Array.isArray(payload.tasks) ||
        (payload.version === 2 && (!Number.isSafeInteger(payload.pruned_tasks_total) || payload.pruned_tasks_total < 0))) {
      throw new Error('PeerLink snapshot schema is invalid; refusing unsafe recovery');
    }
    const seenTaskIds = new Set();
    const seenIdempotencyKeys = new Set();
    for (const saved of payload.tasks) {
      if (!saved || typeof saved.task_id !== 'string' || !saved.task_id ||
          typeof saved.idempotency_key !== 'string' || !saved.idempotency_key ||
          !['QUEUED', 'LEASED', 'COMPLETED', 'FAILED'].includes(saved.status) ||
          seenTaskIds.has(saved.task_id) || seenIdempotencyKeys.has(saved.idempotency_key)) {
        throw new Error('PeerLink snapshot task state is invalid; refusing unsafe recovery');
      }
      seenTaskIds.add(saved.task_id);
      seenIdempotencyKeys.add(saved.idempotency_key);
      const task = { ...saved };
      if (task.status === 'LEASED') {
        task.status = 'QUEUED';
        task.peer_id = null;
        task.lease_until = null;
      }
      tasks.set(task.task_id, task);
      idempotency.set(task.idempotency_key, task.task_id);
    }
    snapshotSequence = payload.sequence;
    journalSequence = payload.sequence;
    prunedTasksTotal = payload.version === 2 ? payload.pruned_tasks_total : 0;
    return true;
  }

  function compactJournal(upToSequence) {
    const raw = fs.existsSync(journalPath) ? fs.readFileSync(journalPath, 'utf8') : '';
    const retained = [];
    let expectedSequence = upToSequence + 1;
    for (const line of raw.split(/\r?\n/)) {
      if (!line) continue;
      let event;
      try { event = JSON.parse(line); }
      catch { throw new Error('PeerLink journal is corrupt during compaction; refusing to discard data'); }
      if (event.seq === undefined) continue; // Covered legacy records are represented by the snapshot.
      if (!Number.isSafeInteger(event.seq) || event.seq < 1) {
        throw new Error('PeerLink journal sequence is invalid during compaction');
      }
      if (event.seq > upToSequence) {
        if (event.seq !== expectedSequence) {
          throw new Error('PeerLink journal sequence gap during compaction; refusing to discard data');
        }
        retained.push(line);
        expectedSequence++;
      }
    }
    writeDurableFile(journalPath, retained.length ? retained.join('\n') + '\n' : '');
    journalEventCount = retained.length;
  }

  // Snapshot and journal form one recovery unit; commit the snapshot before compaction.
  // A failed compaction leaves the prior journal intact and replayable alongside the snapshot.
  function createSnapshot() {
    const savedTasks = [...tasks.values()].map(task => {
      const saved = { ...task };
      if (saved.status === 'LEASED') {
        saved.status = 'QUEUED';
        saved.peer_id = null;
        saved.lease_until = null;
      }
      return saved;
    });
    const payload = {
      format: 'peerlink-snapshot',
      version: 2,
      sequence: journalSequence,
      pruned_tasks_total: prunedTasksTotal,
      tasks: savedTasks
    };
    const envelope = {
      payload,
      sha256: crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex')
    };
    writeDurableFile(snapshotPath, JSON.stringify(envelope) + '\n');
    snapshotSequence = journalSequence;
    compactJournal(snapshotSequence);
    return {
      snapshot_sequence: snapshotSequence,
      snapshot_tasks: savedTasks.length,
      journal_events: journalEventCount,
      journal_bytes: fs.existsSync(journalPath) ? fs.statSync(journalPath).size : 0
    };
  }

  function ensureSnapshotBeforeAppend() {
    if (snapshotEveryEvents === 0 && snapshotMaxJournalBytes === 0) return;
    const journalBytes = fs.existsSync(journalPath) ? fs.statSync(journalPath).size : 0;
    const eventThresholdReached = snapshotEveryEvents > 0 && journalEventCount >= snapshotEveryEvents;
    const byteThresholdReached = snapshotMaxJournalBytes > 0 && journalBytes >= snapshotMaxJournalBytes;
    if (!eventThresholdReached && !byteThresholdReached) return;

    try {
      // A prior snapshot may already cover the journal if compaction failed.
      // Retry compaction without rewriting the same snapshot payload.
      if (snapshotSequence === journalSequence && journalEventCount > 0) {
        compactJournal(snapshotSequence);
      } else {
        createSnapshot();
      }
      automaticSnapshotsTotal += 1;
      lastAutomaticSnapshotAt = new Date().toISOString();
      lastAutomaticSnapshotError = null;
    } catch (error) {
      automaticSnapshotFailuresTotal += 1;
      lastAutomaticSnapshotError = String(error.message || error).slice(0, 300);
      error.status = 503;
      error.code = 'snapshot_compaction_required';
      throw error;
    }
  }

  function restore() {
    const hasSnapshot = restoreSnapshot();
    if (fs.existsSync(journalPath)) {
      const raw = fs.readFileSync(journalPath, 'utf8');
      const lines = raw.split(/\r?\n/).filter(Boolean);
      for (let i = 0; i < lines.length; i++) {
        let event;
        try { event = JSON.parse(lines[i]); }
        catch { throw new Error('PeerLink journal is corrupt at line ' + (i + 1) + '; refusing unsafe replay'); }
        if (event.seq === undefined) {
          if (hasSnapshot) continue; // The validated snapshot already covers the legacy prefix.
          event.seq = journalSequence + 1;
        }
        if (!Number.isSafeInteger(event.seq) || event.seq < 1) {
          throw new Error('PeerLink journal has an invalid sequence at line ' + (i + 1) + '; refusing unsafe replay');
        }
        if (event.seq <= snapshotSequence) continue;
        if (event.seq !== journalSequence + 1) {
          throw new Error('PeerLink journal sequence gap at line ' + (i + 1) + '; refusing unsafe replay');
        }
        applyEvent(event);
        journalSequence = event.seq;
        journalEventCount++;
      }
    }
    for (const task of tasks.values()) if (task.status === 'QUEUED') enqueueTask(task.task_id);
    rebuildTerminalIndex();
  }
  const recoveryStartedAt = performance.now();
  restore();
  ensureSnapshotBeforeAppend();
  pruneTerminalTasks(now());
  recoveryDurationMs = Math.max(0, performance.now() - recoveryStartedAt);

  function authenticate(req, res) {
    const supplied = String(req.headers.authorization || '').match(/^Bearer ([^\s]+)$/)?.[1] || '';
    if (bearerMatches(req, token)) return { role: 'controller' };
    const peer = peerSessions.get(supplied);
    if (peer && crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(peer.session_token))) {
      return { role: 'peer', peer };
    }
    send(res, 401, { ok: false, error: 'unauthorized' });
    return null;
  }

  function compareExpiry(a, b) {
    return a.lease_until - b.lease_until || a.task_id.localeCompare(b.task_id);
  }

  function heapPush(entry) {
    expiryHeap.push(entry);
    let index = expiryHeap.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (compareExpiry(expiryHeap[parent], entry) <= 0) break;
      expiryHeap[index] = expiryHeap[parent];
      index = parent;
    }
    expiryHeap[index] = entry;
  }

  function heapPop() {
    if (expiryHeap.length === 0) return null;
    const root = expiryHeap[0];
    const last = expiryHeap.pop();
    if (expiryHeap.length > 0) {
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        if (left >= expiryHeap.length) break;
        let child = left;
        if (right < expiryHeap.length && compareExpiry(expiryHeap[right], expiryHeap[left]) < 0) child = right;
        if (compareExpiry(expiryHeap[child], last) >= 0) break;
        expiryHeap[index] = expiryHeap[child];
        index = child;
      }
      expiryHeap[index] = last;
    }
    return root;
  }

  function addPeerLease(peerId, taskId) {
    let taskIds = leasedTasksByPeer.get(peerId);
    if (!taskIds) {
      taskIds = new Set();
      leasedTasksByPeer.set(peerId, taskIds);
    }
    if (!taskIds.has(taskId)) {
      taskIds.add(taskId);
      activeLeaseCount += 1;
    }
  }

  function removePeerLease(peerId, taskId) {
    const taskIds = leasedTasksByPeer.get(peerId);
    if (!taskIds) return;
    if (taskIds.delete(taskId)) activeLeaseCount -= 1;
    if (taskIds.size === 0) leasedTasksByPeer.delete(peerId);
  }

  function pushExpiry(task) {
    heapPush({
      task_id: task.task_id,
      peer_id: task.peer_id,
      lease_until: task.lease_until,
      fence_token: task.fence_token || 0
    });
  }

  function compactExpiryHeapIfNeeded() {
    if (expiryHeap.length <= Math.max(64, activeLeaseCount * 4)) return;
    expiryHeap.length = 0;
    for (const [peerId, taskIds] of leasedTasksByPeer) {
      for (const taskId of taskIds) {
        const task = tasks.get(taskId);
        if (task && task.status === 'LEASED' && task.peer_id === peerId) pushExpiry(task);
      }
    }
  }

  function isCurrentLease(entry, task) {
    return Boolean(task && task.status === 'LEASED' &&
      task.peer_id === entry.peer_id &&
      task.lease_until === entry.lease_until &&
      (task.fence_token || 0) === entry.fence_token);
  }

  function expireLeases(nowMs = now()) {
    while (expiryHeap.length > 0) {
      const entry = expiryHeap[0];
      const task = tasks.get(entry.task_id);
      if (!isCurrentLease(entry, task)) {
        heapPop();
        continue;
      }
      if (entry.lease_until > nowMs) break;

      // Keep the root and task state intact if the durable append fails.
      append({ kind: 'task_requeued', task_id: task.task_id, reason: 'lease_expired', fence_token: task.fence_token || 0 });
      heapPop();
      removePeerLease(task.peer_id, task.task_id);
      task.status = 'QUEUED';
      task.peer_id = null;
      task.lease_until = null;
      enqueueTask(task.task_id);
    }
    compactExpiryHeapIfNeeded();
  }

  const handler = async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/health') {
        return send(res, 200, {
          ok: true, service: 'heavenzfire-peerlink-hub', protocol_version: PROTOCOL_VERSION,
          host, port, peers_online: [...peers.values()].filter(p => now() - p.last_seen < 45000).length,
          queued_tasks: [...tasks.values()].filter(t => t.status === 'QUEUED').length,
          active_leases: [...tasks.values()].filter(t => t.status === 'LEASED').length,
          persistence: 'checksummed-snapshot+jsonl',
          journal_events: journalEventCount,
          journal_bytes: fs.existsSync(journalPath) ? fs.statSync(journalPath).size : 0,
          snapshot_sequence: snapshotSequence,
          snapshot_present: fs.existsSync(snapshotPath),
          terminal_tasks: terminalTaskCount,
          terminal_retention_ttl_ms: terminalRetentionMs,
          terminal_retention_max_tasks: maxTerminalTasks,
          pruned_tasks_total: prunedTasksTotal,
          snapshot_policy_every_events: snapshotEveryEvents,
          snapshot_policy_max_journal_bytes: snapshotMaxJournalBytes,
          automatic_snapshots_total: automaticSnapshotsTotal,
          automatic_snapshot_failures_total: automaticSnapshotFailuresTotal,
          last_automatic_snapshot_at: lastAutomaticSnapshotAt,
          last_automatic_snapshot_error: lastAutomaticSnapshotError,
          backup_directory: backupDirectory,
          backup_max_count: maxBackups,
          recovery_duration_ms: Number(recoveryDurationMs.toFixed(3))
        });
      }
      const auth = authenticate(req, res);
      if (!auth) return;

      if (req.method === 'POST' && url.pathname === '/v1/admin/snapshot') {
        if (auth.role !== 'controller') return send(res, 403, { ok: false, error: 'controller_auth_required' });
        try { return send(res, 200, { ok: true, ...createSnapshot() }); }
        catch (error) { error.status = 500; throw error; }
      }
      if (req.method === 'POST' && url.pathname === '/v1/admin/backup') {
        if (auth.role !== 'controller') return send(res, 403, { ok: false, error: 'controller_auth_required' });
        try {
          createSnapshot();
          const backup = createBackup({ journalPath, snapshotPath, backupDirectory, maxBackups, signingKey: backupSigningKey, signingKeyId: backupSigningKeyId, requireSignature: backupRequireSignature });
          return send(res, 201, { ok: true, ...backup });
        } catch (error) {
          error.status = 500;
          error.code = 'backup_creation_failed';
          throw error;
        }
      }
      if (req.method === 'POST' && url.pathname === '/v1/admin/backup/verify') {
        if (auth.role !== 'controller') return send(res, 403, { ok: false, error: 'controller_auth_required' });
        const body = await readJson(req, 4096);
        if (typeof body.backup_id !== 'string' || !/^backup-[0-9]+-[0-9]+-[a-f0-9]{8}$/.test(body.backup_id)) {
          return send(res, 400, { ok: false, error: 'invalid_backup_id' });
        }
        try {
          const target = path.resolve(backupDirectory, body.backup_id);
          if (path.dirname(target) !== backupDirectory) return send(res, 400, { ok: false, error: 'invalid_backup_id' });
          return send(res, 200, verifyBackup(target, { verificationKey: backupSigningKey, verificationKeyId: backupSigningKeyId, requireSignature: backupRequireSignature }));
        } catch (error) {
          return send(res, 422, { ok: false, error: 'backup_verification_failed', message: String(error.message || error).slice(0, 300) });
        }
      }
      if (req.method === 'POST' && url.pathname === '/v1/admin/retention/sweep') {
        if (auth.role !== 'controller') return send(res, 403, { ok: false, error: 'controller_auth_required' });
        const pruned = pruneTerminalTasks();
        return send(res, 200, {
          ok: true,
          pruned,
          terminal_tasks: terminalTaskCount,
          pruned_tasks_total: prunedTasksTotal,
          max_terminal_tasks: maxTerminalTasks,
          terminal_ttl_ms: terminalRetentionMs
        });
      }

      if (req.method === 'GET' && url.pathname === '/v1/admin/nodes') {
        if (auth.role !== 'controller') return send(res, 403, { ok: false, error: 'controller_auth_required' });
        const at = now();
        return send(res, 200, { ok: true, nodes: [...peers.values()].map(peer => ({ peer_id: peer.peer_id, capabilities: peer.capabilities, resources: peer.resources, last_seen: peer.last_seen, online: at - peer.last_seen < 45000 })) });
      }
      if (req.method === 'POST' && url.pathname === '/v1/peers/register') {
        if (auth.role !== 'controller') return send(res, 403, { ok: false, error: 'controller_auth_required' });
        const body = await readJson(req, 8192);
        if (!validPeerId(body.peer_id) || !validNonce(body.client_nonce) ||
            body.protocol_version !== PROTOCOL_VERSION) {
          return send(res, 400, { ok: false, error: 'invalid_handshake' });
        }
        if (peers.has(body.peer_id)) {
          return send(res, 409, { ok: false, error: 'peer_id_already_registered' });
        }
        const capabilities = validateCapabilities(body.capabilities || []);
        const resources = validateResources(body.resources || {});
        const sessionToken = crypto.randomBytes(32).toString('hex');
        const peer = {
          peer_id: body.peer_id, capabilities, resources, registered_at: new Date().toISOString(),
          last_seen: now(), session_token: sessionToken
        };
        peers.set(peer.peer_id, peer);
        peerSessions.set(sessionToken, peer);
        return send(res, 200, {
          ok: true, protocol_version: PROTOCOL_VERSION, peer_id: peer.peer_id,
          client_nonce: body.client_nonce, server_nonce: crypto.randomBytes(24).toString('base64url'),
          session_token: peer.session_token, heartbeat_interval_ms: 15000,
          lease_ms: leaseMs, capabilities, resources
        });
      }

      if (auth.role === 'peer') {
        const peer = auth.peer;
        if (req.method === 'POST' && url.pathname === '/v1/peers/heartbeat') {
          const body = await readJson(req, 4096);
          if (body.peer_id !== peer.peer_id) return send(res, 403, { ok: false, error: 'peer_identity_mismatch' });
          const heartbeatAt = now();
          expireLeases(heartbeatAt);
          peer.last_seen = heartbeatAt;
          if (body.resources !== undefined) peer.resources = validateResources(body.resources);
          let leaseExtended = false;
          const peerTaskIds = leasedTasksByPeer.get(peer.peer_id);
          if (peerTaskIds) {
            for (const taskId of [...peerTaskIds]) {
              const task = tasks.get(taskId);
              if (!task || task.status !== 'LEASED' || task.peer_id !== peer.peer_id) {
                removePeerLease(peer.peer_id, taskId);
                continue;
              }
              task.lease_until = heartbeatAt + leaseMs;
              pushExpiry(task);
              leaseExtended = true;
            }
          }
          compactExpiryHeapIfNeeded();
          return send(res, 200, { ok: true, peer_id: peer.peer_id, lease_extended: leaseExtended, at: new Date().toISOString() });
        }
        if (req.method === 'POST' && url.pathname === '/v1/peers/poll') {
          const body = await readJson(req, 4096);
          if (body.peer_id !== peer.peer_id) return send(res, 403, { ok: false, error: 'peer_identity_mismatch' });
          peer.last_seen = now();
          expireLeases();
          const supported = new Set(peer.capabilities);
          const task = peekNextQueuedTask(supported);
          if (!task) return send(res, 200, { ok: true, task: null, idle: true });
          const fenceToken = (task.fence_token || 0) + 1;
          append({ kind: 'task_claimed', task_id: task.task_id, peer_id: peer.peer_id, fence_token: fenceToken });
          task.status = 'LEASED';
          task.peer_id = peer.peer_id;
          task.fence_token = fenceToken;
          task.lease_until = now() + leaseMs;
          addPeerLease(peer.peer_id, task.task_id);
          pushExpiry(task);
          consumeQueuedTask(task.task_id);
          return send(res, 200, { ok: true, task: { task_id: task.task_id, type: task.type, payload: task.payload }, lease_ms: leaseMs, fence_token: fenceToken });
        }
        if (req.method === 'POST' && url.pathname === '/v1/peers/result') {
          const body = await readJson(req, 65536);
          if (body.peer_id !== peer.peer_id || typeof body.task_id !== 'string') {
            return send(res, 400, { ok: false, error: 'invalid_result_identity' });
          }
          const task = tasks.get(body.task_id);
          if (!task || task.status !== 'LEASED' || task.peer_id !== peer.peer_id) return send(res, 409, { ok: false, error: 'task_lease_not_owned' });
          if (!Number.isSafeInteger(body.fence_token) || body.fence_token !== task.fence_token) return send(res, 409, { ok: false, error: 'task_fence_token_mismatch', current_fence_token: task.fence_token });
          const ok = body.ok === true;
          const result = ok && body.result && typeof body.result === 'object' && !Array.isArray(body.result)
            ? body.result : null;
          if (ok && !result) return send(res, 400, { ok: false, error: 'invalid_result_payload' });
          if (result && Buffer.byteLength(JSON.stringify(result), 'utf8') > 48 * 1024) {
            return send(res, 413, { ok: false, error: 'result_payload_too_large' });
          }
          const error = ok ? null : String(body.error || 'worker_failed').slice(0, 500);
          const completedAt = new Date(now()).toISOString();
          append({ kind: 'task_result', task_id: task.task_id, peer_id: peer.peer_id, fence_token: task.fence_token, ok, result, error, completed_at: completedAt });
          task.status = ok ? 'COMPLETED' : 'FAILED';
          task.result = result;
          task.error = error;
          task.completed_at = completedAt;
          terminalHeapPush({ task_id: task.task_id, completed_at: Date.parse(completedAt) });
          terminalTaskCount += 1;
          removePeerLease(task.peer_id, task.task_id);
          task.lease_until = null;
          compactExpiryHeapIfNeeded();
          const pruned = pruneTerminalTasks(now());
          return send(res, 200, { ok: true, task_id: task.task_id, status: task.status, pruned });
        }
        return send(res, 404, { ok: false, error: 'not_found' });
      }

      if (req.method === 'POST' && url.pathname === '/v1/tasks') {
        const body = await readJson(req, 32768);
        const task = validateTask(body.task);
        pruneTerminalTasks(now());
        const existingId = idempotency.get(task.idempotency_key);
        if (existingId) return send(res, 200, { ok: true, duplicate: true, task: taskView(tasks.get(existingId)) });
        if (tasks.size >= 5000) return send(res, 503, { ok: false, error: 'task_capacity_reached' });
        if (tasks.has(task.task_id)) return send(res, 409, { ok: false, error: 'task_id_conflict' });
        const stored = { ...task, status: 'QUEUED', peer_id: null, lease_until: null, fence_token: 0, result: null, error: null };
        append({ kind: 'task_queued', task: { task_id: task.task_id, idempotency_key: task.idempotency_key, type: task.type, payload: task.payload, created_at: task.created_at } });
        tasks.set(task.task_id, stored);
        idempotency.set(task.idempotency_key, task.task_id);
        enqueueTask(task.task_id);
        return send(res, 202, { ok: true, duplicate: false, task: taskView(stored) });
      }

      if (req.method === 'GET' && url.pathname.startsWith('/v1/tasks/')) {
        const id = decodeURIComponent(url.pathname.slice('/v1/tasks/'.length));
        const task = tasks.get(id);
        return task ? send(res, 200, { ok: true, task: taskView(task) }) : send(res, 404, { ok: false, error: 'task_not_found' });
      }
      return send(res, 404, { ok: false, error: 'not_found' });
    } catch (error) {
      return send(res, error.status || 400, { ok: false, error: error.code || 'request_failed', message: String(error.message || 'request failed').slice(0, 300) });
    }
  };

  function taskView(task) {
    if (!task) return null;
    return {
      task_id: task.task_id, idempotency_key: task.idempotency_key, type: task.type,
      status: task.status, peer_id: task.peer_id, created_at: task.created_at,
      completed_at: task.completed_at || null,
      fence_token: task.fence_token || 0, result: task.result, error: task.error
    };
  }

  const server = tls
    ? https.createServer({ key: tls.key, cert: tls.cert }, handler)
    : http.createServer(handler);

  return Object.freeze({
    server,
    listen() {
      return new Promise((resolve, reject) => {
        const onError = error => { server.off('listening', onListening); reject(error); };
        const onListening = () => { server.off('error', onError); resolve(server.address()); };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, host);
      });
    },
    close() {
      if (closed) return Promise.resolve();
      closed = true;
      return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    },
    get closed() { return closed; }
  });
}

module.exports = { createPeerLinkHub };
