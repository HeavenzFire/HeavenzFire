'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { canonicalize, parseStrictJson } = require('../QuantumLab/signed-packet-auth.cjs');

function fail(code) { const error = new Error(code); error.code = code; throw error; }
function digest(value) { return crypto.createHash('sha256').update(canonicalize(value)).digest('hex'); }

class PeerLinkTaskSigner {
  constructor({ registry, senderId, chainId, statePath } = {}) {
    if (!registry || typeof registry.signPacket !== 'function' || typeof registry.getActiveKey !== 'function') fail('peerlink_key_registry_required');
    if (typeof senderId !== 'string' || typeof chainId !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(senderId) ||
        !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(chainId)) fail('peerlink_signer_identity_invalid');
    if (typeof statePath !== 'string' || !statePath.trim()) fail('peerlink_signer_state_path_required');
    this.registry = registry;
    this.senderId = senderId;
    this.chainId = chainId;
    this.statePath = path.resolve(statePath);
    this.lockPath = this.statePath + '.lock';
    this.closed = false;
    fs.mkdirSync(path.dirname(this.statePath), { recursive: true, mode: 0o700 });
    this.lockFd = fs.openSync(this.lockPath, 'wx', 0o600);
    try {
      fs.writeSync(this.lockFd, JSON.stringify({ pid: process.pid }) + '\n');
      fs.fsyncSync(this.lockFd);
      this.load();
    } catch (error) { this.close(); throw error; }
  }

  activeKey() {
    const key = this.registry.getActiveKey({ senderId: this.senderId, chainId: this.chainId });
    if (!key) fail('peerlink_active_signing_key_missing');
    return key;
  }

  load() {
    const key = this.activeKey();
    if (!fs.existsSync(this.statePath)) {
      this.state = { schema_version: 1, senderId: this.senderId, chainId: this.chainId,
        epoch: key.epoch, seq: 0, hash: null, pending: null };
      this.persist();
      return;
    }
    const stat = fs.lstatSync(this.statePath);
    if (!stat.isFile() || stat.isSymbolicLink()) fail('peerlink_signer_state_not_regular_file');
    const raw = fs.readFileSync(this.statePath, 'utf8');
    if (!raw.endsWith('\n')) fail('peerlink_signer_state_incomplete');
    let parsed;
    try { parsed = parseStrictJson(raw); } catch { fail('peerlink_signer_state_invalid_json'); }
    const { checksum, ...state } = parsed || {};
    if (!state || state.schema_version !== 1 || state.senderId !== this.senderId ||
        state.chainId !== this.chainId || !Number.isSafeInteger(state.epoch) ||
        !Number.isSafeInteger(state.seq) || state.seq < 0 ||
        (state.hash !== null && (typeof state.hash !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(state.hash))) ||
        (state.pending !== null && typeof state.pending !== 'object') ||
        checksum !== digest(state)) fail('peerlink_signer_state_integrity_failure');
    this.state = state;
    if (this.state.epoch !== key.epoch) {
      if (this.state.pending) fail('pending_packet_from_previous_epoch_requires_operator_resolution');
      const previous = { ...this.state };
      this.state.epoch = key.epoch;
      this.state.seq = 0;
      this.state.hash = null;
      try { this.persist(); } catch (error) { this.state = previous; throw error; }
    }
  }

  persist() {
    const content = canonicalize({ ...this.state, checksum: digest(this.state) }) + '\n';
    const temporary = this.statePath + '.tmp-' + crypto.randomUUID();
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try { fs.writeFileSync(fd, content, 'utf8'); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    try {
      fs.renameSync(temporary, this.statePath);
      try { fs.chmodSync(this.statePath, 0o600); } catch { /* Windows ACLs apply. */ }
      try { const dir = fs.openSync(path.dirname(this.statePath), 'r'); try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); } }
      catch { /* Directory fsync is platform-dependent. */ }
    } catch (error) {
      try { fs.unlinkSync(temporary); } catch { /* best effort */ }
      throw error;
    }
  }

  signTaskPacket(task) {
    if (this.closed) fail('peerlink_task_signer_closed');
    if (!task || typeof task !== 'object' || Array.isArray(task) || typeof task.task_id !== 'string') fail('peerlink_task_invalid');
    const key = this.activeKey();
    if (key.epoch !== this.state.epoch) {
      if (this.state.pending) fail('pending_packet_from_previous_epoch_requires_operator_resolution');
      const previous = { ...this.state };
      this.state.epoch = key.epoch;
      this.state.seq = 0;
      this.state.hash = null;
      try { this.persist(); } catch (error) { this.state = previous; throw error; }
    }
    const taskDigest = digest(task);
    if (this.state.pending) {
      const pending = this.state.pending;
      if (pending.task_id !== task.task_id || pending.task_digest !== taskDigest) fail('previous_signed_task_pending_acknowledgement');
      const packet = this.registry.signPacket({
        senderId: this.senderId, chainId: this.chainId, seq: pending.seq,
        prevHash: pending.prev_hash, packetType: 'TASK_PROPOSAL',
        payload: { task }, issuedAt: pending.issued_at
      });
      if (packet.packet_hash !== pending.packet_hash || packet.packet_id !== pending.packet_id) fail('pending_packet_reconstruction_mismatch');
      return packet;
    }
    const seq = this.state.seq + 1;
    const issuedAt = Date.now();
    const packet = this.registry.signPacket({
      senderId: this.senderId, chainId: this.chainId, seq, prevHash: this.state.hash,
      packetType: 'TASK_PROPOSAL', payload: { task }, issuedAt
    });
    const previous = { ...this.state };
    this.state.seq = seq;
    this.state.hash = packet.packet_hash;
    this.state.pending = {
      task_id: task.task_id, task_digest: taskDigest, seq,
      prev_hash: packet.prev_hash, issued_at: issuedAt,
      packet_hash: packet.packet_hash, packet_id: packet.packet_id
    };
    try { this.persist(); } catch (error) { this.state = previous; throw error; }
    return packet;
  }

  acknowledge(packet) {
    if (this.closed) fail('peerlink_task_signer_closed');
    const pending = this.state.pending;
    if (!pending || !packet || packet.packet_id !== pending.packet_id || packet.packet_hash !== pending.packet_hash) return false;
    const previous = { ...this.state };
    this.state.pending = null;
    try { this.persist(); } catch (error) { this.state = previous; throw error; }
    return true;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (Number.isInteger(this.lockFd)) {
      try { fs.closeSync(this.lockFd); } finally { this.lockFd = null; }
    }
    try { fs.unlinkSync(this.lockPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

module.exports = { PeerLinkTaskSigner };
