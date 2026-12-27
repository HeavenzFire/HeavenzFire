'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  PROTOCOL, canonicalize, parseStrictJson, generateEd25519KeyPair,
  createSignedPacket, packetHash, verifySignedPacket, InMemoryChainStore, FileChainStore
} = require('./signed-packet-auth.cjs');

function fixture(options = {}) {
  const pair = options.pair || generateEd25519KeyPair();
  const now = 1800000000000;
  const packet = createSignedPacket({
    chainId: options.chainId || 'chain-main',
    epoch: options.epoch === undefined ? 7 : options.epoch,
    senderId: options.senderId || 'worker-a',
    keyId: options.keyId || 'key-a',
    seq: options.seq === undefined ? 1 : options.seq,
    prevHash: options.prevHash === undefined ? null : options.prevHash,
    packetType: options.packetType || 'TASK_RESULT',
    payload: options.payload || { answer: 42, label: 'café', nested: { ok: true } },
    issuedAt: options.issuedAt === undefined ? now : options.issuedAt,
    privateKey: pair.privateKey
  });
  const keyring = {
    [JSON.stringify([packet.sender_id, packet.key_id])]: {
      publicKey: pair.publicKey, chainId: packet.chain_id, epoch: packet.epoch
    }
  };
  return { pair, packet, keyring, now };
}
function verifier(f, store = new InMemoryChainStore(), overrides = {}) {
  return verifySignedPacket({
    packet: f.packet, keyring: f.keyring, store, now: f.now, ...overrides
  });
}

test('JCS-style canonical JSON sorts keys by UTF-16 and preserves array order', () => {
  assert.equal(canonicalize({ z: 1, a: { y: 2, x: 3 } }), '{"a":{"x":3,"y":2},"z":1}');
  assert.notEqual(canonicalize([1, 2]), canonicalize([2, 1]));
  assert.equal(canonicalize(-0), '0');
});

test('canonicalization rejects non-finite numbers, undefined, cycles and accessors', () => {
  assert.throws(() => canonicalize({ n: NaN }), /non_finite_number/);
  assert.throws(() => canonicalize({ n: Infinity }), /non_finite_number/);
  assert.throws(() => canonicalize({ n: Number.MAX_SAFE_INTEGER + 1 }), /unsafe_integer/);
  const hidden = {};
  Object.defineProperty(hidden, 'secret', { value: 1, enumerable: false });
  assert.throws(() => canonicalize(hidden), /non_enumerable_property/);
  assert.throws(() => canonicalize({ n: undefined }), /unsupported_object_value/);
  const cycle = {}; cycle.self = cycle;
  assert.throws(() => canonicalize(cycle), /cyclic_value/);
  const accessor = {};
  Object.defineProperty(accessor, 'x', { enumerable: true, get() { throw new Error('must not execute'); } });
  assert.throws(() => canonicalize(accessor), /accessor_property_not_supported/);
});

test('rejects non-NFC strings and object keys rather than silently normalizing signed bytes', () => {
  assert.throws(() => canonicalize({ value: 'e\u0301' }), /not_nfc/);
  assert.throws(() => canonicalize({ 'e\u0301': 1 }), /not_nfc/);
  assert.equal(canonicalize({ value: 'é' }), '{"value":"é"}');
  assert.throws(() => canonicalize({ value: String.fromCharCode(0xD800) }), /invalid_unicode_scalar/);
});

test('strict JSON parser rejects duplicate keys including escaped-equivalent keys', () => {
  assert.throws(() => parseStrictJson('{"sender_id":"a","sender_id":"b"}'), /duplicate_json_key/);
  assert.throws(() => parseStrictJson('{"a":{"x":1,"x":2}}'), /duplicate_json_key/);
  const escaped = '{"sender_id":"a","sender' + String.fromCharCode(92) + 'u005fid":"b"}';
  assert.throws(() => parseStrictJson(escaped), /duplicate_json_key/);
});

test('strict JSON parser rejects malformed, trailing, oversized and deeply nested input', () => {
  for (const input of ['{"a":}', '{"a":1,}', '[1,]', '{"a":1} trailing', '{"a":01}']) {
    assert.throws(() => parseStrictJson(input));
  }
  assert.throws(() => parseStrictJson('x'.repeat(1024 * 1024 + 1)), /packet_too_large/);
  assert.throws(() => parseStrictJson('['.repeat(70) + '0' + ']'.repeat(70)), /maximum_depth_exceeded/);
});

test('creates an Ed25519 packet with domain-separated signature and content hash', async () => {
  const f = fixture();
  assert.equal(f.packet.protocol, PROTOCOL);
  assert.match(f.packet.packet_id, /^sha256:[a-f0-9]{64}$/);
  assert.match(f.packet.packet_hash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(f.packet.packet_hash, packetHash(f.packet));
  assert.equal(Object.isFrozen(f.packet.payload), true);
  assert.equal(Object.isFrozen(f.packet.payload.nested), true);
  assert.equal((await verifier(f)).ok, true);
});

test('packet identity cryptographically binds chain, epoch, sender and sequence', () => {
  const f = fixture();
  const otherSender = fixture({ senderId: 'worker-b', pair: f.pair });
  assert.notEqual(otherSender.packet.packet_id, f.packet.packet_id);
  assert.notEqual(otherSender.packet.packet_hash, f.packet.packet_hash);
  const otherChain = fixture({ chainId: 'chain-other', pair: f.pair });
  const otherEpoch = fixture({ epoch: 8, pair: f.pair });
  const otherSequence = createSignedPacket({
    chainId: f.packet.chain_id, epoch: f.packet.epoch, senderId: f.packet.sender_id,
    keyId: f.packet.key_id, seq: 2, prevHash: f.packet.packet_hash,
    packetType: 'TASK_RESULT', payload: f.packet.payload, issuedAt: f.now + 1,
    privateKey: f.pair.privateKey
  });
  assert.notEqual(otherChain.packet.signature, f.packet.signature);
  assert.notEqual(otherEpoch.packet.signature, f.packet.signature);
  assert.notEqual(otherSequence.signature, f.packet.signature);
  assert.notEqual(otherSequence.packet_id, f.packet.packet_id);
});

test('rejects signature tampering and payload substitution', async () => {
  const f = fixture();
  const changedSignature = f.packet.signature[0] === 'A' ? 'B' : 'A';
  const badSignature = { ...f.packet, signature: changedSignature + f.packet.signature.slice(1) };
  const badPayload = { ...f.packet, payload: { answer: 43, label: 'café' } };
  assert.equal((await verifySignedPacket({ packet: badSignature, keyring: f.keyring, store: new InMemoryChainStore(), now: f.now })).reason, 'packet_hash_mismatch');
  assert.equal((await verifySignedPacket({ packet: badPayload, keyring: f.keyring, store: new InMemoryChainStore(), now: f.now })).reason, 'packet_hash_mismatch');
  const resignedHashOnly = { ...badSignature };
  resignedHashOnly.packet_hash = packetHash(resignedHashOnly);
  assert.equal((await verifySignedPacket({ packet: resignedHashOnly, keyring: f.keyring, store: new InMemoryChainStore(), now: f.now })).reason, 'signature_invalid');
});

test('rejects unknown, revoked and cross-chain or cross-epoch sender keys', async () => {
  const f = fixture();
  const empty = await verifySignedPacket({ packet: f.packet, keyring: {}, store: new InMemoryChainStore(), now: f.now });
  assert.equal(empty.reason, 'sender_key_untrusted_or_revoked');
  const composite = JSON.stringify([f.packet.sender_id, f.packet.key_id]);
  const revoked = { ...f.keyring, [composite]: { ...f.keyring[composite], revoked: true } };
  assert.equal((await verifySignedPacket({ packet: f.packet, keyring: revoked, store: new InMemoryChainStore(), now: f.now })).reason, 'sender_key_untrusted_or_revoked');
  const wrongScope = { ...f.keyring, [composite]: { ...f.keyring[composite], chainId: 'other' } };
  assert.equal((await verifySignedPacket({ packet: f.packet, keyring: wrongScope, store: new InMemoryChainStore(), now: f.now })).reason, 'sender_key_scope_mismatch');
});

test('rejects impersonation by changing sender identity without its private key', async () => {
  const f = fixture();
  const impersonated = { ...f.packet, sender_id: 'admin' };
  impersonated.packet_id = f.packet.packet_id;
  impersonated.packet_hash = packetHash(impersonated);
  assert.equal((await verifySignedPacket({ packet: impersonated, keyring: f.keyring, store: new InMemoryChainStore(), now: f.now })).reason, 'packet_id_binding_invalid');
});

test('rejects malformed packet types, unknown fields, missing fields and bad hashes without throwing', async () => {
  const f = fixture();
  const malformed = [
    null,
    [],
    { ...f.packet, protocol: 'v0' },
    { ...f.packet, epoch: -1 },
    { ...f.packet, seq: 0 },
    { ...f.packet, prev_hash: 'bad' },
    { ...f.packet, packet_type: '../admin' },
    { ...f.packet, packet_type: 'UNKNOWN_TYPE' },
    { ...f.packet, signature: 'not-a-signature' },
    { ...f.packet, packet_hash: 'bad' },
    { ...f.packet, extra: true },
    Object.fromEntries(Object.entries(f.packet).filter(([key]) => key !== 'sender_id'))
  ];
  for (const packet of malformed) {
    const result = await verifySignedPacket({ packet, keyring: f.keyring, store: new InMemoryChainStore(), now: f.now });
    assert.equal(result.ok, false);
    assert.equal(typeof result.reason, 'string');
  }
});

test('accepts exactly the next sequence and previous packet hash', async () => {
  const f = fixture();
  const store = new InMemoryChainStore();
  assert.equal((await verifier(f, store)).ok, true);
  const next = createSignedPacket({
    chainId: f.packet.chain_id, epoch: f.packet.epoch, senderId: f.packet.sender_id,
    keyId: f.packet.key_id, seq: 2, prevHash: f.packet.packet_hash,
    packetType: 'TASK_RESULT', payload: { answer: 43 }, issuedAt: f.now + 1,
    privateKey: f.pair.privateKey
  });
  const nextResult = await verifySignedPacket({ packet: next, keyring: f.keyring, store, now: f.now + 1 });
  assert.equal(nextResult.ok, true);
});

test('rejects replay, rollback, sequence gaps and forks with bounded head state', async () => {
  const f = fixture();
  const store = new InMemoryChainStore();
  assert.equal((await verifier(f, store)).ok, true);
  assert.equal((await verifier(f, store)).reason, 'replay_rollback_or_fork_detected');
  const seq3 = createSignedPacket({
    chainId: f.packet.chain_id, epoch: f.packet.epoch, senderId: f.packet.sender_id,
    keyId: f.packet.key_id, seq: 3, prevHash: f.packet.packet_hash,
    packetType: 'TASK_RESULT', payload: { answer: 44 }, issuedAt: f.now + 2,
    privateKey: f.pair.privateKey
  });
  assert.equal((await verifySignedPacket({ packet: seq3, keyring: f.keyring, store, now: f.now + 2 })).reason, 'replay_rollback_or_fork_detected');
  const fork = createSignedPacket({
    chainId: f.packet.chain_id, epoch: f.packet.epoch, senderId: f.packet.sender_id,
    keyId: f.packet.key_id, seq: 2, prevHash: f.packet.packet_hash,
    packetType: 'TASK_RESULT', payload: { answer: 99 }, issuedAt: f.now + 2,
    privateKey: f.pair.privateKey
  });
  const winner = createSignedPacket({
    chainId: f.packet.chain_id, epoch: f.packet.epoch, senderId: f.packet.sender_id,
    keyId: f.packet.key_id, seq: 2, prevHash: f.packet.packet_hash,
    packetType: 'TASK_RESULT', payload: { answer: 45 }, issuedAt: f.now + 2,
    privateKey: f.pair.privateKey
  });
  assert.equal((await verifySignedPacket({ packet: winner, keyring: f.keyring, store, now: f.now + 2 })).ok, true);
  assert.equal((await verifySignedPacket({ packet: fork, keyring: f.keyring, store, now: f.now + 2 })).reason, 'replay_rollback_or_fork_detected');
  assert.equal(store.snapshot().length, 1);
});

test('requires atomic replay state instead of allocating an unbounded seen-set', async () => {
  const f = fixture();
  const result = await verifier(f, null);
  assert.equal(result.reason, 'atomic_chain_store_required');
  const store = new InMemoryChainStore();
  await verifier(f, store);
  assert.equal(store.snapshot().length, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(store, 'seen'), false);
});

test('rejects old epochs and out-of-window timestamps', async () => {
  const f = fixture();
  const store = new InMemoryChainStore();
  assert.equal((await verifier(f, store)).ok, true);
  assert.equal((await verifier(f, store, { now: f.now + 300001 })).reason, 'packet_time_out_of_window');
  const newerEpoch = fixture({ epoch: 8 });
  assert.equal((await verifier(newerEpoch, store)).ok, true);
  const oldEpochPacket = fixture({ epoch: 7, seq: 1 });
  assert.equal((await verifier(oldEpochPacket, store)).reason, 'replay_rollback_or_fork_detected');
  const skippedEpoch = fixture({ epoch: 10 });
  assert.equal((await verifier(skippedEpoch, store)).reason, 'replay_rollback_or_fork_detected');
});

test('concurrent same-sequence submissions admit only one fork winner', async () => {
  const f = fixture();
  const store = new InMemoryChainStore();
  await verifier(f, store);
  const candidates = [1, 2].map(answer => createSignedPacket({
    chainId: f.packet.chain_id, epoch: f.packet.epoch, senderId: f.packet.sender_id,
    keyId: f.packet.key_id, seq: 2, prevHash: f.packet.packet_hash,
    packetType: 'TASK_RESULT', payload: { answer }, issuedAt: f.now + 1,
    privateKey: f.pair.privateKey
  }));
  const results = await Promise.all(candidates.map(packet => verifySignedPacket({
    packet, keyring: f.keyring, store, now: f.now + 1
  })));
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.equal(results.filter(result => !result.ok).length, 1);
});

test('chain identifiers do not alias when sender and chain contain separators', async () => {
  const a = fixture({ chainId: 'a:b', senderId: 'c' });
  const b = fixture({ chainId: 'a', senderId: 'b:c' });
  const store = new InMemoryChainStore();
  assert.equal((await verifier(a, store)).ok, true);
  assert.equal((await verifier(b, store)).ok, true);
});

test('packet verification catches malformed input and storage exceptions without crashing', async () => {
  const f = fixture();
  assert.equal((await verifySignedPacket({ packet: '{bad', keyring: f.keyring, store: new InMemoryChainStore(), now: f.now })).ok, false);
  assert.equal((await verifySignedPacket({ packet: '{"sender_id":"worker-a","sender_id":"worker-b"}', keyring: f.keyring, store: new InMemoryChainStore(), now: f.now })).reason, 'duplicate_json_key');
  const brokenStore = { async accept() { throw new Error('disk unavailable'); } };
  const result = await verifier(f, brokenStore);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'disk unavailable');
});


test('bounds in-memory sender checkpoint cardinality instead of retaining every packet ID', async () => {
  const store = new InMemoryChainStore({ maxSenders: 1 });
  const first = fixture({ senderId: 'sender-one' });
  assert.equal((await verifier(first, store)).ok, true);
  const second = fixture({ senderId: 'sender-two' });
  assert.equal((await verifier(second, store)).reason, 'replay_rollback_or_fork_detected');
  assert.equal(store.snapshot().length, 1);
});


test('file chain store durably persists replay heads without packet payloads or private keys', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-file-chain-'));
  const filePath = path.join(dir, 'replay-chain.jsonl');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const f = fixture();
  const first = new FileChainStore({ filePath });
  assert.equal((await verifier(f, first)).ok, true);
  first.close();
  const persisted = fs.readFileSync(filePath, 'utf8');
  assert.equal(persisted.includes('café'), false);
  assert.equal(persisted.includes(f.pair.privateKey), false);
  assert.equal(persisted.includes('answer'), false);
  const restored = new FileChainStore({ filePath });
  assert.equal(restored.snapshot().length, 1);
  assert.equal((await verifier(f, restored)).reason, 'replay_rollback_or_fork_detected');
  restored.close();
});

test('file chain store enforces a single writer and releases its lock on close', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-file-chain-lock-'));
  const filePath = path.join(dir, 'replay-chain.jsonl');
  try {
    const first = new FileChainStore({ filePath });
    assert.throws(() => new FileChainStore({ filePath }), /EEXIST/);
    first.close();
    const second = new FileChainStore({ filePath });
    second.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('file chain store fails closed on a corrupt or truncated journal', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-file-chain-corrupt-'));
  const filePath = path.join(dir, 'replay-chain.jsonl');
  try {
    const firstStore = new FileChainStore({ filePath });
    const f = fixture();
    const verified = await verifier(f, firstStore, { deferCommit: true });
    assert.equal(verified.ok, true);
    assert.equal(firstStore.accept(verified.record), true);
    firstStore.close();
    fs.appendFileSync(filePath, 'corrupt\n');
    assert.throws(() => new FileChainStore({ filePath }), /file_chain_corrupt_line_2/);
    fs.writeFileSync(filePath, '{"version":1}', { mode: 0o600 });
    assert.throws(() => new FileChainStore({ filePath }), /file_chain_incomplete_tail/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('file chain store is poisoned after an append fsync failure until journal replay', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-file-chain-fsync-failure-'));
  const filePath = path.join(dir, 'replay-chain.jsonl');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new FileChainStore({ filePath });
  const f = fixture();
  const verified = await verifier(f, store, { deferCommit: true });
  assert.equal(verified.ok, true);

  const originalFsync = fs.fsyncSync;
  let injected = false;
  fs.fsyncSync = fd => {
    if (!injected) {
      injected = true;
      throw new Error('simulated fsync failure after append');
    }
    return originalFsync(fd);
  };
  try {
    assert.throws(() => store.accept(verified.record), /simulated fsync failure after append/);
  } finally {
    fs.fsyncSync = originalFsync;
  }

  assert.equal(injected, true);
  assert.equal(store.canAccept(verified.record), false);
  assert.throws(() => store.accept(verified.record), /file_chain_store_poisoned/);
  assert.equal(store.has(verified.record), false);
  assert.ok(fs.readFileSync(filePath, 'utf8').endsWith('\n'));

  store.close();
  const restored = new FileChainStore({ filePath });
  assert.equal(restored.has(verified.record), true);
  assert.equal(restored.canAccept(verified.record), false);
  restored.close();
});

test('deferred packet verification validates sequence without committing and replay store can reconcile persisted acceptance', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-deferred-chain-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new FileChainStore({ filePath: path.join(dir, 'replay.jsonl') });
  t.after(() => store.close());
  const first = fixture();
  const verified = await verifier(first, store, { deferCommit: true });
  assert.equal(verified.ok, true);
  assert.equal(store.snapshot().length, 0);
  assert.equal(store.has(verified.record), false);
  assert.equal(store.canAccept(verified.record), true);
  assert.equal(store.accept(verified.record), true);
  assert.equal(store.has(verified.record), true);
  assert.equal(store.canAccept(verified.record), false);

  const second = fixture({ pair: first.pair, seq: 2, prevHash: first.packet.packet_hash });
  const next = await verifier(second, store, { deferCommit: true });
  assert.equal(next.ok, true);
  assert.equal(store.accept(next.record), true);
  assert.equal(store.has(verified.record), true, 'an earlier accepted packet remains represented by the current chain head');
  assert.equal(store.has(next.record), true);
  assert.equal((await verifier(first, store)).ok, false, 'ordinary verification still rejects replay');
});
