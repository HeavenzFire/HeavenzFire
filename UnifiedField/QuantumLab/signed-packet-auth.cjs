'use strict';

const crypto = require('node:crypto');

const PROTOCOL = 'heavenzfire.signed-packet.v1';
const SIGN_DOMAIN = Buffer.from('HEAVENZFIRE\0PACKET-SIGNATURE\0V1\0', 'utf8');
const HASH_DOMAIN = 'HEAVENZFIRE\0PACKET-HASH\0V1\0';
const ID_DOMAIN = 'HEAVENZFIRE\0PACKET-ID\0V1\0';
const HASH_RE = /^sha256:[a-f0-9]{64}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const PACKET_TYPES = Object.freeze(['TASK_PROPOSAL', 'TASK_RESULT', 'HEARTBEAT', 'AUDIT_EVENT', 'CONTROL']);
const REQUIRED = Object.freeze([
  'protocol', 'chain_id', 'epoch', 'sender_id', 'key_id', 'seq',
  'prev_hash', 'packet_id', 'packet_type', 'payload', 'issued_at',
  'signature', 'packet_hash'
]);
const MAX_PACKET_BYTES = 1024 * 1024;
const MAX_DEPTH = 64;
const MAX_NODES = 100000;

function fail(code) { throw new TypeError(code); }
function validId(value) { return typeof value === 'string' && ID_RE.test(value); }
function assertId(value, field) { if (!validId(value)) fail(field + '_invalid'); }
function sha256Bytes(bytes) { return 'sha256:' + crypto.createHash('sha256').update(bytes).digest('hex'); }
function assertNfc(value, field) {
  if (value.normalize('NFC') !== value) fail(field + '_not_nfc');
  for (let i = 0; i < value.length; i += 1) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xD800 && unit <= 0xDBFF) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xDC00 && next <= 0xDFFF)) fail(field + '_invalid_unicode_scalar');
      i += 1;
    } else if (unit >= 0xDC00 && unit <= 0xDFFF) fail(field + '_invalid_unicode_scalar');
  }
}
function quote(value) {
  assertNfc(value, 'string');
  return JSON.stringify(value);
}

// RFC 8785/JCS-compatible for the JSON value subset used here:
// ECMAScript number serialization, UTF-16 code-unit key ordering, no NaN/Infinity,
// and no Unicode normalization. This protocol rejects non-NFC text rather than
// silently rewriting signed data, so every implementation sees one text form.
function canonicalize(value, depth = 0, seen = new Set(), budget = { nodes: 0 }) {
  if (depth > MAX_DEPTH) fail('maximum_depth_exceeded');
  budget.nodes += 1;
  if (budget.nodes > MAX_NODES) fail('maximum_nodes_exceeded');
  if (value === null) return 'null';
  if (typeof value === 'string') return quote(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail('non_finite_number');
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) fail('unsafe_integer');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) fail('unsupported_array_prototype');
    if (seen.has(value)) fail('cyclic_value');
    seen.add(value);
    const keys = Reflect.ownKeys(value).filter(key => key !== 'length');
    if (keys.some(key => typeof key !== 'string' || !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length)) {
      fail('non_index_array_property');
    }
    const parts = [];
    for (let i = 0; i < value.length; i += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
      if (!descriptor || descriptor.get || descriptor.set) fail('sparse_or_accessor_array');
      parts.push(canonicalize(descriptor.value, depth + 1, seen, budget));
    }
    seen.delete(value);
    return '[' + parts.join(',') + ']';
  }
  if (typeof value !== 'object' ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    fail('unsupported_value_type');
  }
  if (seen.has(value)) fail('cyclic_value');
  seen.add(value);
  if (Object.getOwnPropertySymbols(value).length) fail('symbol_key_not_supported');
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const ownKeys = Reflect.ownKeys(value);
  if (ownKeys.some(key => typeof key !== 'string')) fail('symbol_key_not_supported');
  if (ownKeys.some(key => !descriptors[key].enumerable)) fail('non_enumerable_property');
  const keys = ownKeys.sort(); // JS sort is UTF-16 code-unit order (JCS).
  const parts = [];
  for (const key of keys) {
    assertNfc(key, 'object_key');
    if (key === '__proto__' || key === 'prototype') fail('unsafe_object_key');
    const descriptor = descriptors[key];
    if (!descriptor || descriptor.get || descriptor.set) fail('accessor_property_not_supported');
    const item = descriptor.value;
    if (item === undefined || typeof item === 'function' || typeof item === 'symbol' || typeof item === 'bigint') {
      fail('unsupported_object_value');
    }
    parts.push(quote(key) + ':' + canonicalize(item, depth + 1, seen, budget));
  }
  seen.delete(value);
  return '{' + parts.join(',') + '}';
}

function packetIdFields(packet) {
  return {
    chain_id: packet.chain_id,
    epoch: packet.epoch,
    sender_id: packet.sender_id,
    seq: packet.seq
  };
}
function packetIdFor(packet) {
  return sha256Bytes(Buffer.from(ID_DOMAIN + canonicalize(packetIdFields(packet)), 'utf8'));
}
function unsignedPacket(packet) {
  const copy = Object.create(null);
  for (const key of REQUIRED) {
    if (key !== 'signature' && key !== 'packet_hash') copy[key] = packet[key];
  }
  return copy;
}
function packetHash(packet) {
  const copy = Object.create(null);
  for (const key of REQUIRED) if (key !== 'packet_hash') copy[key] = packet[key];
  return sha256Bytes(Buffer.from(HASH_DOMAIN + canonicalize(copy), 'utf8'));
}
function signingBytes(packet) {
  return Buffer.concat([SIGN_DOMAIN, Buffer.from(canonicalize(unsignedPacket(packet)), 'utf8')]);
}
function decodeSignature(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(value)) return null;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.length === 64 ? bytes : null;
}
function keyringEntry(keyring, senderId, keyId, allowRevoked = false) {
  if (!keyring || typeof keyring !== 'object') return null;
  const descriptor = Object.getOwnPropertyDescriptor(keyring, JSON.stringify([senderId, keyId]));
  if (!descriptor || descriptor.get || descriptor.set) return null;
  const entry = descriptor.value;
  if (!entry || typeof entry !== 'object') return null;
  const publicKeyDescriptor = Object.getOwnPropertyDescriptor(entry, 'publicKey');
  const revokedDescriptor = Object.getOwnPropertyDescriptor(entry, 'revoked');
  if (!publicKeyDescriptor || publicKeyDescriptor.get || publicKeyDescriptor.set ||
      revokedDescriptor?.get || revokedDescriptor?.set || (revokedDescriptor?.value === true && !allowRevoked) ||
      !publicKeyDescriptor.value) return null;
  try { return { publicKey: crypto.createPublicKey(publicKeyDescriptor.value), entry }; }
  catch { return null; }
}
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    Object.freeze(value);
  }
  return value;
}
function generateEd25519KeyPair() {
  const pair = crypto.generateKeyPairSync('ed25519');
  return Object.freeze({
    privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  });
}
function createSignedPacket(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('packet_input_invalid');
  const safePayload = JSON.parse(canonicalize(input.payload));
  const packet = {
    protocol: PROTOCOL,
    chain_id: input.chainId,
    epoch: input.epoch,
    sender_id: input.senderId,
    key_id: input.keyId,
    seq: input.seq,
    prev_hash: input.prevHash === undefined ? null : input.prevHash,
    packet_id: '',
    packet_type: input.packetType,
    payload: safePayload,
    issued_at: input.issuedAt,
    signature: '',
    packet_hash: ''
  };
  validateUnsigned(packet);
  packet.packet_id = packetIdFor(packet);
  let signatureBytes;
  if (typeof input.sign === 'function') {
    signatureBytes = input.sign(signingBytes(packet));
    if (signatureBytes && typeof signatureBytes.then === 'function') fail('async_signer_not_supported');
    if (typeof signatureBytes === 'string') signatureBytes = decodeSignature(signatureBytes);
    if (!Buffer.isBuffer(signatureBytes) || signatureBytes.length !== 64) fail('signer_returned_invalid_signature');
  } else {
    if (typeof input.privateKey !== 'string' && (!input.privateKey || typeof input.privateKey !== 'object')) fail('private_key_or_signer_required');
    signatureBytes = crypto.sign(null, signingBytes(packet), crypto.createPrivateKey(input.privateKey));
  }
  packet.signature = signatureBytes.toString('base64url');
  packet.packet_hash = packetHash(packet);
  deepFreeze(packet.payload);
  return Object.freeze(packet);
}
function validateUnsigned(packet) {
  if (!packet || typeof packet !== 'object' || Array.isArray(packet)) fail('packet_not_object');
  if (packet.protocol !== PROTOCOL) fail('protocol_invalid');
  assertId(packet.chain_id, 'chain_id');
  assertId(packet.sender_id, 'sender_id');
  assertId(packet.key_id, 'key_id');
  if (!Number.isSafeInteger(packet.epoch) || packet.epoch < 0) fail('epoch_invalid');
  if (!Number.isSafeInteger(packet.seq) || packet.seq < 1) fail('sequence_invalid');
  if (packet.prev_hash !== null) {
    if (typeof packet.prev_hash !== 'string' || !HASH_RE.test(packet.prev_hash)) fail('previous_hash_invalid');
  } else if (packet.seq !== 1) fail('previous_hash_required');
  if (!PACKET_TYPES.includes(packet.packet_type)) fail('packet_type_invalid');
  if (!Number.isSafeInteger(packet.issued_at) || packet.issued_at < 0) fail('issued_at_invalid');
  if (!packet.payload || typeof packet.payload !== 'object' || Array.isArray(packet.payload)) fail('payload_must_be_object');
  const payloadJson = canonicalize(packet.payload);
  if (Buffer.byteLength(payloadJson, 'utf8') > MAX_PACKET_BYTES) fail('payload_too_large');
}
function validatePacketShape(packet) {
  if (!packet || typeof packet !== 'object' || Array.isArray(packet) ||
      (Object.getPrototypeOf(packet) !== Object.prototype && Object.getPrototypeOf(packet) !== null) ||
      Object.getOwnPropertySymbols(packet).length) fail('packet_object_shape_invalid');
  const ownDescriptors = Object.getOwnPropertyDescriptors(packet);
  for (const field of REQUIRED) {
    const descriptor = ownDescriptors[field];
    if (!descriptor || descriptor.get || descriptor.set) fail('packet_field_accessor_or_missing');
  }
  validateUnsigned(packet);
  const keys = Object.keys(packet).sort();
  const expected = REQUIRED.slice().sort();
  if (keys.length !== expected.length || keys.some((key, index) => key !== expected[index])) fail('packet_fields_invalid');
  if (typeof packet.signature !== 'string' || !decodeSignature(packet.signature)) fail('signature_malformed');
  if (typeof packet.packet_id !== 'string' || packet.packet_id !== packetIdFor(packet)) fail('packet_id_binding_invalid');
  if (typeof packet.packet_hash !== 'string' || !HASH_RE.test(packet.packet_hash)) fail('packet_hash_invalid');
}
function parseStrictJson(text) {
  if (typeof text !== 'string') fail('json_input_not_string');
  if (Buffer.byteLength(text, 'utf8') > MAX_PACKET_BYTES) fail('packet_too_large');
  let offset = 0;
  let nodes = 0;
  function whitespace() { while (offset < text.length && /[\x20\t\r\n]/.test(text[offset])) offset += 1; }
  function stringToken() {
    const start = offset;
    if (text[offset] !== '"') fail('json_string_expected');
    offset += 1;
    while (offset < text.length) {
      const c = text[offset++];
      if (c === '"') {
        let value;
        try { value = JSON.parse(text.slice(start, offset)); } catch { fail('json_string_invalid'); }
        assertNfc(value, 'json_string');
        return value;
      }
      if (c === '\\') {
        if (offset >= text.length) fail('json_escape_truncated');
        const escape = text[offset++];
        if (escape === 'u') {
          const hex = text.slice(offset, offset + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('json_unicode_escape_invalid');
          offset += 4;
        } else if (!'"\\/bfnrt'.includes(escape)) fail('json_escape_invalid');
      } else if (c.charCodeAt(0) < 0x20) fail('json_control_character');
    }
    fail('json_string_unterminated');
  }
  function value(depth) {
    if (depth > MAX_DEPTH) fail('maximum_depth_exceeded');
    nodes += 1;
    if (nodes > MAX_NODES) fail('maximum_nodes_exceeded');
    whitespace();
    const c = text[offset];
    if (c === '{') {
      offset += 1; whitespace();
      const names = new Set();
      if (text[offset] === '}') { offset += 1; return; }
      while (true) {
        whitespace();
        const key = stringToken();
        if (names.has(key)) fail('duplicate_json_key');
        names.add(key);
        whitespace();
        if (text[offset++] !== ':') fail('json_colon_expected');
        value(depth + 1);
        whitespace();
        const separator = text[offset++];
        if (separator === '}') return;
        if (separator !== ',') fail('json_object_separator_invalid');
      }
    }
    if (c === '[') {
      offset += 1; whitespace();
      if (text[offset] === ']') { offset += 1; return; }
      while (true) {
        value(depth + 1); whitespace();
        const separator = text[offset++];
        if (separator === ']') return;
        if (separator !== ',') fail('json_array_separator_invalid');
      }
    }
    if (c === '"') { stringToken(); return; }
    const rest = text.slice(offset);
    const match = /^(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(rest);
    if (!match) fail('json_value_invalid');
    const token = match[0];
    if (token[0] === '-' || /^[0-9]/.test(token)) {
      const number = Number(token);
      if (!Number.isFinite(number)) fail('non_finite_number');
    }
    offset += token.length;
  }
  value(0); whitespace();
  if (offset !== text.length) fail('json_trailing_data');
  let parsed;
  try { parsed = JSON.parse(text); } catch { fail('json_parse_failed'); }
  canonicalize(parsed);
  return parsed;
}
function encodePacket(packet) {
  validatePacketShape(packet);
  if (packet.packet_hash !== packetHash(packet)) fail('packet_hash_mismatch');
  return canonicalize(packet);
}
class InMemoryChainStore {
  constructor({ maxSenders = 10000 } = {}) {
    if (!Number.isSafeInteger(maxSenders) || maxSenders < 1) fail('max_senders_invalid');
    this.maxSenders = maxSenders;
    this.heads = new Map();
    this.acceptedRecords = new Map();
  }
  canAccept(record) {
    if (!record || typeof record.chainId !== 'string' || !validId(record.chainId) ||
        typeof record.senderId !== 'string' || !validId(record.senderId) ||
        !Number.isSafeInteger(record.epoch) || record.epoch < 0 ||
        !Number.isSafeInteger(record.seq) || record.seq < 1 ||
        (record.prevHash !== null && (typeof record.prevHash !== 'string' || !HASH_RE.test(record.prevHash))) ||
        typeof record.packetHash !== 'string' || !HASH_RE.test(record.packetHash)) return false;
    const key = JSON.stringify([record.chainId, record.senderId]);
    const current = this.heads.get(key);
    if (!current) return this.heads.size < this.maxSenders && record.seq === 1 && record.prevHash === null;
    return (record.epoch === current.epoch && record.seq === current.seq + 1 && record.prevHash === current.hash) ||
      (record.epoch === current.epoch + 1 && record.seq === 1 && record.prevHash === null);
  }
  has(record) {
    if (!record || typeof record.chainId !== 'string' || typeof record.senderId !== 'string' ||
        !Number.isSafeInteger(record.epoch) || !Number.isSafeInteger(record.seq) ||
        typeof record.packetHash !== 'string') return false;
    const key = JSON.stringify([record.chainId, record.senderId, record.epoch, record.seq]);
    return this.acceptedRecords.get(key) === record.packetHash;
  }
  async accept(record) {
    if (!this.canAccept(record)) return false;
    const key = JSON.stringify([record.chainId, record.senderId]);
    this.heads.set(key, { epoch: record.epoch, seq: record.seq, hash: record.packetHash });
    this.acceptedRecords.set(JSON.stringify([record.chainId, record.senderId, record.epoch, record.seq]), record.packetHash);
    return true;
  }
  snapshot() {
    return Array.from(this.heads.entries()).map(([key, value]) => ({ key, ...value }));
  }
}
async function verifySignedPacket({ packet, keyring, store, now = Date.now(), maxClockSkewMs = 300000, deferCommit = false, skipSequenceCheck = false, allowRevokedKey = false }) {
  try {
    if (typeof packet === 'string') packet = parseStrictJson(packet);
    validatePacketShape(packet);
    if (packet.packet_hash !== packetHash(packet)) return { ok: false, reason: 'packet_hash_mismatch' };
    if ((skipSequenceCheck && !deferCommit) || (allowRevokedKey && !skipSequenceCheck)) {
      return { ok: false, reason: 'historical_verification_mode_invalid' };
    }
    const trusted = keyringEntry(keyring, packet.sender_id, packet.key_id, allowRevokedKey);
    if (!trusted) return { ok: false, reason: 'sender_key_untrusted_or_revoked' };
    const entry = trusted.entry;
    const chainScope = Object.getOwnPropertyDescriptor(entry, 'chainId');
    const epochScope = Object.getOwnPropertyDescriptor(entry, 'epoch');
    if (!chainScope || chainScope.get || chainScope.set || !epochScope || epochScope.get || epochScope.set ||
        chainScope.value !== packet.chain_id || epochScope.value !== packet.epoch) {
      return { ok: false, reason: 'sender_key_scope_mismatch' };
    }
    const signature = decodeSignature(packet.signature);
    if (!crypto.verify(null, signingBytes(packet), trusted.publicKey, signature)) return { ok: false, reason: 'signature_invalid' };
    if (!Number.isSafeInteger(now) || !Number.isSafeInteger(maxClockSkewMs) || maxClockSkewMs < 0 ||
        packet.issued_at > now + maxClockSkewMs || packet.issued_at < now - maxClockSkewMs) {
      return { ok: false, reason: 'packet_time_out_of_window' };
    }
    if (!store || typeof store.accept !== 'function') return { ok: false, reason: 'atomic_chain_store_required' };
    const record = {
      chainId: packet.chain_id, epoch: packet.epoch, senderId: packet.sender_id,
      seq: packet.seq, prevHash: packet.prev_hash, packetId: packet.packet_id,
      packetHash: packet.packet_hash
    };
    if (deferCommit) {
      if (!skipSequenceCheck && (typeof store.canAccept !== 'function' || !store.canAccept(record))) {
        return { ok: false, reason: 'replay_rollback_or_fork_detected' };
      }
      return { ok: true, packetId: packet.packet_id, packetHash: packet.packet_hash, seq: packet.seq, record };
    }
    const accepted = await store.accept(record);
    if (!accepted) return { ok: false, reason: 'replay_rollback_or_fork_detected' };
    return { ok: true, packetId: packet.packet_id, packetHash: packet.packet_hash, seq: packet.seq };
  } catch (error) {
    return { ok: false, reason: error && typeof error.message === 'string' ? error.message : 'malformed_packet' };
  }
}

const fs = require('node:fs');
const path = require('node:path');
const FILE_CHAIN_DOMAIN = 'HEAVENZFIRE\0FILE-CHAIN-RECORD\0V1\0';

class FileChainStore {
  constructor({ filePath, maxSenders = 10000 } = {}) {
    if (typeof filePath !== 'string' || !filePath.trim()) fail('file_chain_path_required');
    if (!Number.isSafeInteger(maxSenders) || maxSenders < 1) fail('max_senders_invalid');
    this.filePath = path.resolve(filePath);
    this.lockPath = this.filePath + '.lock';
    this.maxSenders = maxSenders;
    this.heads = new Map();
    this.acceptedRecords = new Map();
    this.lastRecordHash = '0'.repeat(64);
    this.closed = false;
    this.poisoned = false;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    const lockFd = fs.openSync(this.lockPath, 'wx', 0o600);
    this.lockFd = lockFd;
    try {
      fs.writeSync(lockFd, JSON.stringify({ pid: process.pid, opened_at: new Date().toISOString() }) + '\n');
      fs.fsyncSync(lockFd);
      this.replay();
    } catch (error) {
      this.close();
      throw error;
    }
  }
  replay() {
    if (!fs.existsSync(this.filePath)) return;
    const stat = fs.lstatSync(this.filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) fail('file_chain_not_regular_file');
    const raw = fs.readFileSync(this.filePath, 'utf8');
    if (raw && !raw.endsWith('\n')) fail('file_chain_incomplete_tail');
    const lines = raw.split(/\r?\n/).filter(Boolean);
    for (let i = 0; i < lines.length; i += 1) {
      let event;
      try { event = parseStrictJson(lines[i]); } catch { fail('file_chain_corrupt_line_' + (i + 1)); }
      if (!event || event.version !== 1 || event.previous_record_hash !== this.lastRecordHash ||
          !event.record || typeof event.record !== 'object' || Array.isArray(event.record) ||
          typeof event.record_hash !== 'string') fail('file_chain_integrity_failure_line_' + (i + 1));
      const expected = sha256Bytes(Buffer.from(FILE_CHAIN_DOMAIN + canonicalize({
        version: event.version, previous_record_hash: event.previous_record_hash, record: event.record
      }), 'utf8'));
      if (event.record_hash !== expected) fail('file_chain_hash_mismatch_line_' + (i + 1));
      if (!this.applyRecord(event.record)) fail('file_chain_sequence_invalid_line_' + (i + 1));
      this.acceptedRecords.set(JSON.stringify([event.record.chainId, event.record.senderId, event.record.epoch, event.record.seq]), event.record.packetHash);
      this.lastRecordHash = event.record_hash;
    }
  }
  applyRecord(record) {
    if (!record || typeof record.chainId !== 'string' || !validId(record.chainId) ||
        typeof record.senderId !== 'string' || !validId(record.senderId) ||
        !Number.isSafeInteger(record.epoch) || record.epoch < 0 ||
        !Number.isSafeInteger(record.seq) || record.seq < 1 ||
        (record.prevHash !== null && (typeof record.prevHash !== 'string' || !HASH_RE.test(record.prevHash))) ||
        typeof record.packetHash !== 'string' || !HASH_RE.test(record.packetHash)) return false;
    const key = JSON.stringify([record.chainId, record.senderId]);
    const current = this.heads.get(key);
    if (!current) {
      if (this.heads.size >= this.maxSenders || record.seq !== 1 || record.prevHash !== null) return false;
    } else {
      const next = record.epoch === current.epoch && record.seq === current.seq + 1 && record.prevHash === current.hash;
      const advance = record.epoch === current.epoch + 1 && record.seq === 1 && record.prevHash === null;
      if (!next && !advance) return false;
    }
    this.heads.set(key, { epoch: record.epoch, seq: record.seq, hash: record.packetHash });
    return true;
  }
  canAccept(record) {
    if (this.closed || this.poisoned || !record || typeof record.chainId !== 'string' || !validId(record.chainId) ||
        typeof record.senderId !== 'string' || !validId(record.senderId) ||
        !Number.isSafeInteger(record.epoch) || record.epoch < 0 ||
        !Number.isSafeInteger(record.seq) || record.seq < 1 ||
        (record.prevHash !== null && (typeof record.prevHash !== 'string' || !HASH_RE.test(record.prevHash))) ||
        typeof record.packetHash !== 'string' || !HASH_RE.test(record.packetHash)) return false;
    const key = JSON.stringify([record.chainId, record.senderId]);
    const current = this.heads.get(key);
    if (!current && this.heads.size >= this.maxSenders) return false;
    return !current ? record.seq === 1 && record.prevHash === null :
      (record.epoch === current.epoch && record.seq === current.seq + 1 && record.prevHash === current.hash) ||
      (record.epoch === current.epoch + 1 && record.seq === 1 && record.prevHash === null);
  }
  has(record) {
    if (!record || typeof record.chainId !== 'string' || typeof record.senderId !== 'string' ||
        !Number.isSafeInteger(record.epoch) || !Number.isSafeInteger(record.seq) ||
        typeof record.packetHash !== 'string') return false;
    return this.acceptedRecords.get(JSON.stringify([record.chainId, record.senderId, record.epoch, record.seq])) === record.packetHash;
  }
  accept(record) {
    if (this.closed) fail('file_chain_store_closed');
    if (this.poisoned) fail('file_chain_store_poisoned');
    if (!this.canAccept(record)) return false;
    const key = JSON.stringify([record.chainId, record.senderId]);
    const current = this.heads.get(key);
    const candidate = { chainId: record.chainId, senderId: record.senderId, epoch: record.epoch,
      seq: record.seq, prevHash: record.prevHash, packetHash: record.packetHash };
    const event = { version: 1, previous_record_hash: this.lastRecordHash, record: candidate };
    const recordHash = sha256Bytes(Buffer.from(FILE_CHAIN_DOMAIN + canonicalize(event), 'utf8'));
    const line = canonicalize({ ...event, record_hash: recordHash }) + '\n';
    try {
      const fd = fs.openSync(this.filePath, 'a', 0o600);
      try { fs.writeFileSync(fd, line, { encoding: 'utf8' }); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      try { fs.chmodSync(this.filePath, 0o600); } catch { /* platform ACLs may govern permissions */ }
    } catch (error) {
      // A write/fsync/close failure leaves the on-disk append outcome uncertain.
      // Never retry against rolled-back memory: require close + journal replay.
      this.poisoned = true;
      this.heads.delete(JSON.stringify([candidate.chainId, candidate.senderId]));
      if (current) this.heads.set(key, current);
      throw error;
    }
    this.heads.set(key, { epoch: candidate.epoch, seq: candidate.seq, hash: candidate.packetHash });
    this.acceptedRecords.set(JSON.stringify([candidate.chainId, candidate.senderId, candidate.epoch, candidate.seq]), candidate.packetHash);
    this.lastRecordHash = recordHash;
    return true;
  }
  snapshot() {
    return Array.from(this.heads.entries()).map(([key, value]) => ({ key, ...value }));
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

module.exports = {
  PROTOCOL, PACKET_TYPES, MAX_PACKET_BYTES, canonicalize, parseStrictJson, generateEd25519KeyPair,
  createSignedPacket, validatePacketShape, encodePacket, packetHash, verifySignedPacket,
  InMemoryChainStore, FileChainStore
};
