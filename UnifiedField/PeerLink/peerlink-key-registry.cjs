'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createSignedPacket, canonicalize, parseStrictJson } = require('../QuantumLab/signed-packet-auth.cjs');

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
function fail(code) { const error = new Error(code); error.code = code; throw error; }
function digest(value) { return crypto.createHash('sha256').update(canonicalize(value)).digest('hex'); }
function validateId(value, field) { if (typeof value !== 'string' || !ID.test(value)) fail(field + '_invalid'); }

class PeerLinkKeyRegistry {
  constructor({ filePath, custodyProvider, now = () => new Date().toISOString() } = {}) {
    if (typeof filePath !== 'string' || !filePath.trim()) fail('key_registry_path_required');
    if (!custodyProvider || typeof custodyProvider.createKeyPair !== 'function' ||
        typeof custodyProvider.sign !== 'function' || typeof custodyProvider.destroy !== 'function') {
      fail('persistent_key_custody_provider_required');
    }
    this.filePath = path.resolve(filePath);
    this.lockPath = this.filePath + '.lock';
    this.custody = custodyProvider;
    this.now = now;
    this.records = [];
    this.closed = false;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    this.lockFd = fs.openSync(this.lockPath, 'wx', 0o600);
    try {
      fs.writeSync(this.lockFd, JSON.stringify({ pid: process.pid, opened_at: this.now() }) + '\n');
      fs.fsyncSync(this.lockFd);
      this.load();
    } catch (error) {
      this.close();
      throw error;
    }
  }

  load() {
    if (!fs.existsSync(this.filePath)) return;
    const stat = fs.lstatSync(this.filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) fail('key_registry_not_regular_file');
    const raw = fs.readFileSync(this.filePath, 'utf8');
    if (!raw.endsWith('\n')) fail('key_registry_incomplete_file');
    let parsed;
    try { parsed = parseStrictJson(raw); } catch { fail('key_registry_invalid_json'); }
    if (!parsed || parsed.schema_version !== 1 || !Array.isArray(parsed.records) ||
        parsed.checksum !== digest({ schema_version: parsed.schema_version, records: parsed.records })) {
      fail('key_registry_integrity_failure');
    }
    for (const record of parsed.records) this.validateRecord(record);
    this.records = parsed.records;
  }

  validateRecord(record) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) fail('key_registry_record_invalid');
    validateId(record.senderId, 'sender_id');
    validateId(record.chainId, 'chain_id');
    validateId(record.keyId, 'key_id');
    if (!Number.isSafeInteger(record.epoch) || record.epoch < 1 ||
        typeof record.publicKey !== 'string' || typeof record.keyHandle !== 'string' ||
        !record.keyHandle || record.keyHandle.length > 512 ||
        typeof record.revoked !== 'boolean' || typeof record.createdAt !== 'string') {
      fail('key_registry_record_fields_invalid');
    }
    let key;
    try { key = crypto.createPublicKey(record.publicKey); } catch { fail('key_registry_public_key_invalid'); }
    if (key.asymmetricKeyType !== 'ed25519') fail('key_registry_requires_ed25519');
    if (record.revoked && typeof record.revokedAt !== 'string') fail('key_registry_revocation_timestamp_missing');
  }

  persist() {
    const payload = { schema_version: 1, records: this.records };
    const content = canonicalize({ ...payload, checksum: digest(payload) }) + '\n';
    const temporary = this.filePath + '.tmp-' + crypto.randomUUID();
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try { fs.writeFileSync(fd, content, 'utf8'); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    try {
      fs.renameSync(temporary, this.filePath);
      try { fs.chmodSync(this.filePath, 0o600); } catch { /* Windows ACLs may govern file access. */ }
      try { const dirFd = fs.openSync(path.dirname(this.filePath), 'r'); try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); } }
      catch { /* Directory fsync is not supported on every platform. */ }
    } catch (error) {
      try { fs.unlinkSync(temporary); } catch { /* best-effort temporary cleanup */ }
      throw error;
    }
  }

  async rotate({ senderId, chainId }) {
    if (this.closed) fail('key_registry_closed');
    validateId(senderId, 'sender_id');
    validateId(chainId, 'chain_id');
    const previous = this.records.map(record => ({ ...record }));
    this.records = previous.map(record => ({ ...record }));
    const epoch = this.records.filter(r => r.senderId === senderId && r.chainId === chainId)
      .reduce((max, r) => Math.max(max, r.epoch), 0) + 1;
    const keyId = 'key-' + epoch + '-' + crypto.randomUUID();
    const created = await this.custody.createKeyPair({ senderId, chainId, epoch, keyId });
    if (!created || typeof created.publicKey !== 'string' ||
        typeof created.keyHandle !== 'string' || !created.keyHandle || created.privateKey !== undefined) {
      if (created && created.keyHandle) await this.custody.destroy(created.keyHandle);
      fail('custody_provider_must_return_public_key_and_opaque_handle_only');
    }
    let publicKey;
    try {
      const parsedPublicKey = crypto.createPublicKey(created.publicKey);
      if (parsedPublicKey.asymmetricKeyType !== 'ed25519') throw new Error('key_registry_requires_ed25519');
      publicKey = parsedPublicKey.export({ type: 'spki', format: 'pem' }).toString();
    } catch (error) { await this.custody.destroy(created.keyHandle); throw error; }
    const record = {
      senderId, chainId, epoch, keyId,
      publicKey,
      keyHandle: created.keyHandle, revoked: false, createdAt: this.now()
    };
    for (const item of this.records) {
      if (item.senderId === senderId && item.chainId === chainId && !item.revoked) {
        item.revoked = true;
        item.revokedAt = this.now();
      }
    }
    this.records.push(record);
    try { this.persist(); }
    catch (error) {
      this.records = previous;
      await this.custody.destroy(created.keyHandle);
      throw error;
    }
    for (const item of previous) {
      if (item.senderId === senderId && item.chainId === chainId && !item.revoked) {
        try { await this.custody.destroy(item.keyHandle); } catch { /* Registry revocation remains authoritative. */ }
      }
    }
    return Object.freeze({ senderId, chainId, epoch, keyId, publicKey: record.publicKey });
  }

  async revoke({ senderId, keyId }) {
    if (this.closed) fail('key_registry_closed');
    validateId(senderId, 'sender_id');
    validateId(keyId, 'key_id');
    const record = this.records.find(item => item.senderId === senderId && item.keyId === keyId);
    if (!record) return false;
    if (record.revoked) return true;
    const previousRevokedAt = record.revokedAt;
    record.revoked = true;
    record.revokedAt = this.now();
    try { this.persist(); }
    catch (error) {
      record.revoked = false;
      if (previousRevokedAt === undefined) delete record.revokedAt;
      else record.revokedAt = previousRevokedAt;
      throw error;
    }
    await this.custody.destroy(record.keyHandle);
    return true;
  }

  getActiveKey({ senderId, chainId }) {
    validateId(senderId, 'sender_id');
    validateId(chainId, 'chain_id');
    const record = this.records.find(item => item.senderId === senderId && item.chainId === chainId && !item.revoked);
    return record ? Object.freeze({ senderId, chainId, epoch: record.epoch, keyId: record.keyId, publicKey: record.publicKey }) : null;
  }

  keyring() {
    const out = Object.create(null);
    for (const record of this.records) {
      out[JSON.stringify([record.senderId, record.keyId])] = {
        publicKey: record.publicKey, chainId: record.chainId,
        epoch: record.epoch, revoked: record.revoked
      };
    }
    return out;
  }

  signDetached({ senderId, chainId, bytes, keyId }) {
    if (this.closed) fail('key_registry_closed');
    validateId(senderId, 'sender_id');
    validateId(chainId, 'chain_id');
    if (!Buffer.isBuffer(bytes)) fail('detached_signing_bytes_required');
    const record = this.records.find(item => item.senderId === senderId && item.chainId === chainId &&
      !item.revoked && (!keyId || item.keyId === keyId));
    if (!record) fail('active_signing_key_not_found');
    const signature = this.custody.sign(record.keyHandle, bytes);
    if (!Buffer.isBuffer(signature) || signature.length !== 64) fail('custody_provider_invalid_signature');
    return Object.freeze({ senderId, chainId, epoch: record.epoch, keyId: record.keyId, signature });
  }

  signPacket({ senderId, chainId, seq, prevHash = null, packetType = 'TASK_PROPOSAL', payload, issuedAt = Date.now() }) {
    if (this.closed) fail('key_registry_closed');
    validateId(senderId, 'sender_id');
    validateId(chainId, 'chain_id');
    const record = this.records.find(item => item.senderId === senderId && item.chainId === chainId && !item.revoked);
    if (!record) fail('active_signing_key_not_found');
    return createSignedPacket({
      chainId, epoch: record.epoch, senderId, keyId: record.keyId, seq, prevHash,
      packetType, payload, issuedAt,
      sign: bytes => this.custody.sign(record.keyHandle, bytes)
    });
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

class PeerLinkTrustStore {
  constructor({ filePath } = {}) {
    if (typeof filePath !== 'string' || !filePath.trim()) fail('key_registry_path_required');
    this.filePath = path.resolve(filePath);
    this.current = Object.create(null);
    this.keyring();
  }
  keyring() {
    const stat = fs.lstatSync(this.filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) fail('key_registry_not_regular_file');
    const raw = fs.readFileSync(this.filePath, 'utf8');
    if (!raw.endsWith('\n')) fail('key_registry_incomplete_file');
    let parsed;
    try { parsed = parseStrictJson(raw); } catch { fail('key_registry_invalid_json'); }
    if (!parsed || parsed.schema_version !== 1 || !Array.isArray(parsed.records) ||
        parsed.checksum !== digest({ schema_version: parsed.schema_version, records: parsed.records })) {
      fail('key_registry_integrity_failure');
    }
    const out = Object.create(null);
    for (const record of parsed.records) {
      validateId(record.senderId, 'sender_id');
      validateId(record.chainId, 'chain_id');
      validateId(record.keyId, 'key_id');
      if (!Number.isSafeInteger(record.epoch) || record.epoch < 1 ||
          typeof record.publicKey !== 'string' || typeof record.revoked !== 'boolean') fail('key_registry_record_fields_invalid');
      let key;
      try { key = crypto.createPublicKey(record.publicKey); } catch { fail('key_registry_public_key_invalid'); }
      if (key.asymmetricKeyType !== 'ed25519') fail('key_registry_requires_ed25519');
      out[JSON.stringify([record.senderId, record.keyId])] = {
        publicKey: record.publicKey, chainId: record.chainId, epoch: record.epoch, revoked: record.revoked
      };
    }
    this.current = out;
    return Object.assign(Object.create(null), out);
  }
}

module.exports = { PeerLinkKeyRegistry, PeerLinkTrustStore };
