'use strict';

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { canonicalize, verifySignedPacket } = require('../QuantumLab/signed-packet-auth.cjs');
const { isLoopbackHost, strictLocalOnly } = require('../EgressGateway/strict-local-policy.cjs');
const {
  PROTOCOL_VERSION, send, readJson, bearerMatches, validPeerId, validNonce,
  validateCapabilities, validateTask, isLoopback
} = require('./peerlink-protocol.cjs');

function createPeerLinkHub(options = {}) {
  const token = options.token || process.env.HF_PEERLINK_TOKEN;
  if (typeof token !== 'string' || token.length < 32) {
    throw new Error('HF_PEERLINK_TOKEN must contain at least 32 characters');
  }
  const host = options.host || process.env.HF_PEERLINK_HOST || '127.0.0.1';
  if (strictLocalOnly() && !isLoopbackHost(host)) throw new Error('peerlink_hub_bind_must_be_loopback_in_strict_local_only_mode');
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
  const snapshotPath = options.snapshotPath || process.env.HF_PEERLINK_SNAPSHOT ||
    (journalPath + '.snapshot.json');
  if (path.resolve(snapshotPath) === path.resolve(journalPath)) {
    throw new Error('snapshotPath must differ from journalPath');
  }
  const leaseMs = Math.max(10000, Math.min(Number(options.leaseMs || 60000), 300000));
  const workerIsolationAttested = options.workerIsolationAttested === true || process.env.HF_PEERLINK_WORKER_ISOLATION_ATTESTED === 'true';
  const packetAuth = options.packetAuth || null;
  const requireSignedPackets = options.requireSignedPackets === true || process.env.HF_PEERLINK_REQUIRE_SIGNED_PACKETS === 'true';
  const validPacketStore = store => store && typeof store.accept === 'function' &&
    typeof store.canAccept === 'function' && typeof store.has === 'function';
  if (requireSignedPackets && (!packetAuth || !packetAuth.keyring || !validPacketStore(packetAuth.store))) {
    throw new Error('signed_packet_auth_configuration_required');
  }
  if (packetAuth && (!packetAuth.keyring || !validPacketStore(packetAuth.store))) {
    throw new Error('invalid_signed_packet_auth_configuration');
  }
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const peers = new Map();
  const tasks = new Map();
  const idempotency = new Map();
  const queue = [];
  let closed = false;
  let journalEventCount = 0;
  let journalSequence = 0;
  let snapshotSequence = 0;
  let journalWriteFault = null;
  let recoveryDurationMs = 0;
  let pendingReplayRecords = [];

  fs.mkdirSync(path.dirname(journalPath), { recursive: true });
  fs.mkdirSync(path.dirname(snapshotPath), { recursive: true });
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
    const sequence = journalSequence + 1;
    const fd = fs.openSync(journalPath, 'a', 0o600);
    let fdOpen = true;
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
          // Windows rejects ftruncate on an O_APPEND handle. Close it first,
          // then roll the journal back by path and fsync the restored file.
          fs.closeSync(fd);
          fdOpen = false;
          fs.truncateSync(journalPath, originalSize);
          const rollbackFd = fs.openSync(journalPath, 'r+');
          try { fs.fsyncSync(rollbackFd); } finally { fs.closeSync(rollbackFd); }
        } catch (rollbackError) {
          journalWriteFault = rollbackError;
        }
      }
      throw error;
    } finally {
      if (fdOpen) {
        try { fs.closeSync(fd); } catch {
          // Once fsync succeeds, a close error does not undo the durable append.
        }
      }
    }
  }

  function applyEvent(event) {
    if (event.kind === 'task_queued' && event.task) {
      tasks.set(event.task.task_id, { ...event.task,
        ...(event.signed_packet ? { signed_packet: event.signed_packet } : {}),
        status: 'QUEUED', peer_id: null, lease_until: null, result: null });
      idempotency.set(event.task.idempotency_key, event.task.task_id);
    } else if (event.kind === 'task_claimed' && tasks.has(event.task_id)) {
      const task = tasks.get(event.task_id);
      task.status = 'QUEUED';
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
      task.result = event.result || null;
      task.error = event.error || null;
      task.peer_id = event.peer_id || null;
      task.lease_until = null;
    }
  }


  function authKeyring() {
    return typeof packetAuth.keyring === 'function' ? packetAuth.keyring() : packetAuth.keyring;
  }
  function signedPacketFromEvent(event) {
    const saved = event.signed_packet || (event.task && event.task.signed_packet);
    const task = event.task;
    if (!saved || !task) return null;
    return { ...saved, payload: { task: {
      task_id: task.task_id, idempotency_key: task.idempotency_key,
      type: task.type, payload: task.payload
    } } };
  }
  function signedPacketBindingValid(packet, task) {
    if (!packet || typeof packet !== 'object' || Array.isArray(packet) ||
        packet.packet_type !== 'TASK_PROPOSAL' || !packet.payload ||
        typeof packet.payload !== 'object' || !packet.payload.task ||
        typeof packet.payload.task !== 'object') return false;
    const signedTask = packet.payload.task;
    return signedTask.task_id === task.task_id &&
      signedTask.idempotency_key === task.idempotency_key &&
      signedTask.type === task.type &&
      canonicalize(signedTask.payload) === canonicalize(task.payload) &&
      (!packetAuth.senderId || packet.sender_id === packetAuth.senderId) &&
      (!packetAuth.chainId || packet.chain_id === packetAuth.chainId);
  }
  async function verifyJournalPacket(event) {
    if (!packetAuth) throw new Error('signed_task_journal_without_trust_store');
    const packet = signedPacketFromEvent(event);
    if (!packet || !signedPacketBindingValid(packet, event.task)) {
      throw new Error('signed_task_journal_packet_binding_invalid');
    }
    const historical = await verifySignedPacket({
      packet, keyring: authKeyring(), store: packetAuth.store,
      now: packet.issued_at, maxClockSkewMs: 0,
      deferCommit: true, skipSequenceCheck: true, allowRevokedKey: true
    });
    if (!historical.ok) throw new Error('signed_task_journal_signature_invalid:' + historical.reason);
    if (!packetAuth.store.has(historical.record)) {
      // The signature was verified in historical mode (which permits a now-revoked
      // signing key). FileChainStore.accept performs the current sequence check
      // atomically; a second verifySignedPacket call cannot combine allowRevokedKey
      // with sequence checking by design.
      if (!await packetAuth.store.accept(historical.record)) {
        throw new Error('signed_task_journal_replay_reconciliation_failed');
      }
    }
  }
  async function reconcilePendingReplay() {
    return pendingReplayRecords.length === 0;
  }

  async function restoreSnapshot() {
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
    if (payload.format !== 'peerlink-snapshot' || payload.version !== 1 ||
        !Number.isSafeInteger(payload.sequence) || payload.sequence < 0 ||
        !Array.isArray(payload.tasks)) {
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
      if (task.signed_packet) await verifyJournalPacket({ task: saved, signed_packet: saved.signed_packet });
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
      version: 1,
      sequence: journalSequence,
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

  async function restore() {
    const hasSnapshot = await restoreSnapshot();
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
        if (event.signed_packet) await verifyJournalPacket(event);
        applyEvent(event);
        journalSequence = event.seq;
        journalEventCount++;
      }
    }
    for (const task of tasks.values()) if (task.status === 'QUEUED') queue.push(task.task_id);
  }
  const recoveryStartedAt = performance.now();
  const restorePromise = restore().then(() => {
    recoveryDurationMs = Math.max(0, performance.now() - recoveryStartedAt);
  });

  function authenticate(req, res) {
    const supplied = String(req.headers.authorization || '').match(/^Bearer ([^\s]+)$/)?.[1] || '';
    if (bearerMatches(req, token)) return { role: 'controller' };
    for (const peer of peers.values()) {
      if (peer.session_token && supplied.length === peer.session_token.length &&
          crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(peer.session_token))) {
        return { role: 'peer', peer };
      }
    }
    send(res, 401, { ok: false, error: 'unauthorized' });
    return null;
  }

  function expireLeases(nowMs = now()) {
    for (const task of tasks.values()) {
      if (task.status === 'LEASED' && task.lease_until <= nowMs) {
        // Persist the ownership transition before exposing the task as queued.
        append({ kind: 'task_requeued', task_id: task.task_id, reason: 'lease_expired' });
        task.status = 'QUEUED';
        task.peer_id = null;
        task.lease_until = null;
        queue.push(task.task_id);
      }
    }
  }

  const handler = async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/health') {
        await restorePromise;
        const replayReady = await reconcilePendingReplay();
        expireLeases();
        return send(res, replayReady ? 200 : 503, {
          ok: true, service: 'heavenzfire-peerlink-hub', protocol_version: PROTOCOL_VERSION,
          host, port, peers_online: [...peers.values()].filter(p => Date.now() - p.last_seen < 45000).length,
          queued_tasks: [...tasks.values()].filter(t => t.status === 'QUEUED').length,
          active_leases: [...tasks.values()].filter(t => t.status === 'LEASED').length,
          persistence: 'checksummed-snapshot+jsonl',
          worker_isolation_attested: workerIsolationAttested,
          journal_events: journalEventCount,
          journal_bytes: fs.existsSync(journalPath) ? fs.statSync(journalPath).size : 0,
          snapshot_sequence: snapshotSequence,
          snapshot_present: fs.existsSync(snapshotPath),
          recovery_duration_ms: Number(recoveryDurationMs.toFixed(3)),
          signed_packets: requireSignedPackets ? 'required' : (packetAuth ? 'optional' : 'disabled'),
          signed_task_replay_reconciliation_pending: !replayReady
        });
      }
      const auth = authenticate(req, res);
      if (!auth) return;

      if (req.method === 'POST' && url.pathname === '/v1/admin/snapshot') {
        if (auth.role !== 'controller') return send(res, 403, { ok: false, error: 'controller_auth_required' });
        if (!(await reconcilePendingReplay())) return send(res, 503, { ok: false, error: 'signed_task_replay_reconciliation_pending' });
        try {
          const snapshot = createSnapshot();
          return send(res, 200, { ok: true, ...snapshot });
        } catch (error) {
          error.status = 500;
          throw error;
        }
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
        const peer = {
          peer_id: body.peer_id, capabilities, registered_at: new Date().toISOString(),
          last_seen: Date.now(), session_token: crypto.randomBytes(32).toString('hex')
        };
        peers.set(peer.peer_id, peer);
        return send(res, 200, {
          ok: true, protocol_version: PROTOCOL_VERSION, peer_id: peer.peer_id,
          client_nonce: body.client_nonce, server_nonce: crypto.randomBytes(24).toString('base64url'),
          session_token: peer.session_token, heartbeat_interval_ms: 15000,
          lease_ms: leaseMs, capabilities
        });
      }

      if (auth.role === 'peer') {
        const peer = auth.peer;
        if (req.method === 'POST' && url.pathname === '/v1/peers/heartbeat') {
          const body = await readJson(req, 4096);
          if (body.peer_id !== peer.peer_id) return send(res, 403, { ok: false, error: 'peer_identity_mismatch' });
          const heartbeatAt = now();
          expireLeases(heartbeatAt);
          peer.last_seen = Date.now();
          let leaseExtended = false;
          for (const task of tasks.values()) {
            if (task.status === 'LEASED' && task.peer_id === peer.peer_id && task.lease_until > heartbeatAt) {
              task.lease_until = heartbeatAt + leaseMs;
              leaseExtended = true;
            }
          }
          return send(res, 200, { ok: true, peer_id: peer.peer_id, lease_extended: leaseExtended, at: new Date().toISOString() });
        }
        if (req.method === 'POST' && url.pathname === '/v1/peers/poll') {
          const body = await readJson(req, 4096);
          if (body.peer_id !== peer.peer_id) return send(res, 403, { ok: false, error: 'peer_identity_mismatch' });
          peer.last_seen = Date.now();
          const polledAt = now();
          expireLeases(polledAt);
          const supported = new Set(peer.capabilities);
          const task = queue.map(id => tasks.get(id)).find(item => item && item.status === 'QUEUED' && supported.has(item.type));
          if (!task) return send(res, 200, { ok: true, task: null, idle: true });
          // Persist the claim before mutating in-memory ownership or removing the queue entry.
          append({ kind: 'task_claimed', task_id: task.task_id, peer_id: peer.peer_id });
          task.status = 'LEASED';
          task.peer_id = peer.peer_id;
          task.lease_until = polledAt + leaseMs;
          const index = queue.indexOf(task.task_id);
          if (index >= 0) queue.splice(index, 1);
          return send(res, 200, { ok: true, task: { task_id: task.task_id, type: task.type, payload: task.payload }, lease_ms: leaseMs });
        }
        if (req.method === 'POST' && url.pathname === '/v1/peers/result') {
          const body = await readJson(req, 65536);
          if (body.peer_id !== peer.peer_id || typeof body.task_id !== 'string') {
            return send(res, 400, { ok: false, error: 'invalid_result_identity' });
          }
          const task = tasks.get(body.task_id);
          const resultAt = now();
          const leaseExpired = Boolean(task && task.status === 'LEASED' &&
            task.peer_id === peer.peer_id && task.lease_until <= resultAt);
          expireLeases(resultAt);
          if (leaseExpired) return send(res, 409, { ok: false, error: 'task_lease_expired' });
          if (!task || task.status !== 'LEASED' || task.peer_id !== peer.peer_id) {
            return send(res, 409, { ok: false, error: 'task_lease_not_owned' });
          }
          const ok = body.ok === true;
          const result = ok && body.result && typeof body.result === 'object' && !Array.isArray(body.result)
            ? body.result : null;
          if (ok && !result) return send(res, 400, { ok: false, error: 'invalid_result_payload' });
          if (result && Buffer.byteLength(JSON.stringify(result), 'utf8') > 48 * 1024) {
            return send(res, 413, { ok: false, error: 'result_payload_too_large' });
          }
          const error = ok ? null : String(body.error || 'worker_failed').slice(0, 500);
          append({ kind: 'task_result', task_id: task.task_id, peer_id: peer.peer_id, ok, result, error });
          task.status = ok ? 'COMPLETED' : 'FAILED';
          task.result = result;
          task.error = error;
          task.lease_until = null;
          return send(res, 200, { ok: true, task_id: task.task_id, status: task.status });
        }
        return send(res, 404, { ok: false, error: 'not_found' });
      }

      if (req.method === 'POST' && url.pathname === '/v1/tasks') {
        await restorePromise;
        if (!(await reconcilePendingReplay())) return send(res, 503, { ok: false, error: 'signed_task_replay_reconciliation_pending' });
        expireLeases();
        const body = await readJson(req, 32768);
        const task = validateTask(body.task);
        const signedPacket = body.signed_packet;
        const signedRequired = requireSignedPackets || signedPacket !== undefined;
        const existingId = idempotency.get(task.idempotency_key);
        let verifiedPacketRecord = null;
        let signedPacketMetadata = null;
        if (!signedRequired && existingId) {
          const existing = tasks.get(existingId);
          if (!existing || existing.signed_packet_hash ||
              existing.type !== task.type ||
              canonicalize(existing.payload) !== canonicalize(task.payload)) {
            return send(res, 409, { ok: false, error: 'task_idempotency_binding_conflict' });
          }
          return send(res, 200, { ok: true, duplicate: true, task: taskView(existing) });
        }
        if (signedRequired) {
          if (!packetAuth || !signedPacket || typeof signedPacket !== 'object' || Array.isArray(signedPacket)) {
            return send(res, 401, { ok: false, error: 'signed_task_packet_required' });
          }
          if (!signedPacketBindingValid(signedPacket, task)) {
            return send(res, 401, { ok: false, error: 'signed_task_packet_binding_invalid' });
          }
          if (existingId) {
            const existing = tasks.get(existingId);
            if (!existing || existing.signed_packet_hash !== signedPacket.packet_hash) {
              return send(res, 409, { ok: false, error: 'signed_task_duplicate_binding_conflict' });
            }
            const historical = await verifySignedPacket({
              packet: signedPacket, keyring: authKeyring(), store: packetAuth.store,
              now: signedPacket.issued_at, maxClockSkewMs: 0,
              deferCommit: true, skipSequenceCheck: true, allowRevokedKey: true
            });
            if (!historical.ok || !packetAuth.store.has(historical.record)) {
              return send(res, 401, { ok: false, error: 'signed_task_duplicate_packet_invalid' });
            }
            return send(res, 200, { ok: true, duplicate: true, task: taskView(existing) });
          }
          const verified = await verifySignedPacket({
            packet: signedPacket, keyring: authKeyring(), store: packetAuth.store,
            now: now(), maxClockSkewMs: packetAuth.maxClockSkewMs === undefined ? 300000 : packetAuth.maxClockSkewMs,
            deferCommit: true
          });
          if (!verified.ok) return send(res, 401, { ok: false, error: 'signed_task_packet_' + verified.reason });
          verifiedPacketRecord = verified.record;
          signedPacketMetadata = { ...signedPacket };
          delete signedPacketMetadata.payload;
        }
        if (tasks.size >= 5000) return send(res, 503, { ok: false, error: 'task_capacity_reached' });
        if (tasks.has(task.task_id)) return send(res, 409, { ok: false, error: 'task_id_conflict' });
        const stored = { ...task, status: 'QUEUED', peer_id: null, lease_until: null, result: null, error: null,
          ...(verifiedPacketRecord ? { signed_packet_hash: verifiedPacketRecord.packetHash, signed_packet: signedPacketMetadata } : {}) };
        const queuedEvent = {
          kind: 'task_queued',
          task: { task_id: task.task_id, idempotency_key: task.idempotency_key, type: task.type,
            payload: task.payload, created_at: task.created_at,
            ...(verifiedPacketRecord ? { signed_packet_hash: verifiedPacketRecord.packetHash } : {}) },
          ...(signedPacketMetadata ? { signed_packet: signedPacketMetadata } : {})
        };
        append(queuedEvent);
        tasks.set(task.task_id, stored);
        idempotency.set(task.idempotency_key, task.task_id);
        queue.push(task.task_id);
        if (verifiedPacketRecord) {
          try {
            if (!await packetAuth.store.accept(verifiedPacketRecord)) {
              pendingReplayRecords.push(verifiedPacketRecord);
              return send(res, 202, { ok: true, duplicate: false, replay_reconciliation_pending: true, task: taskView(stored) });
            }
          } catch {
            pendingReplayRecords.push(verifiedPacketRecord);
            return send(res, 202, { ok: true, duplicate: false, replay_reconciliation_pending: true, task: taskView(stored) });
          }
        }
        return send(res, 202, { ok: true, duplicate: false, task: taskView(stored) });
      }

      if (req.method === 'GET' && url.pathname.startsWith('/v1/tasks/')) {
        expireLeases();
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
      result: task.result, error: task.error
    };
  }

  const server = tls
    ? https.createServer({ key: tls.key, cert: tls.cert }, handler)
    : http.createServer(handler);

  return Object.freeze({
    server,
    async listen() {
      await restorePromise;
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
