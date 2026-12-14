# Signed Packet Authentication v1

Status: security protocol reference / review required. This module authenticates packets and enforces a per-sender sequence checkpoint. It is not yet wired into PeerLink, the 16-role runner, or a production durable store.

## Packet envelope

The heavenzfire.signed-packet.v1 envelope contains exactly:
- protocol: protocol identifier.
- chain_id and epoch: signed chain namespace and key epoch.
- sender_id and key_id: trust-registry identity and key selector.
- seq and prev_hash: one-based sender sequence and preceding signed packet hash.
- packet_id: SHA-256 identity over a domain tag and canonical {chain_id, epoch, sender_id, seq}. A packet ID cannot be moved between senders or sequence positions.
- packet_type and payload: typed content. packet_type is restricted to TASK_PROPOSAL, TASK_RESULT, HEARTBEAT, AUDIT_EVENT, or CONTROL.
- issued_at: Unix milliseconds.
- signature: Ed25519 signature encoded as unpadded base64url.
- packet_hash: SHA-256 over a separate hash-domain tag and the canonical signed envelope excluding only packet_hash.

## Canonicalization and parsing

Canonical bytes follow the RFC 8785 / JCS model for the JSON value subset: ECMAScript number serialization, UTF-16 code-unit property ordering, and preserved array order. Non-finite numbers, unsafe integers, undefined values, accessors, cycles, sparse arrays, symbols, BigInts, non-plain objects, non-enumerable object properties, unsafe property names, and excessive depth are rejected. The implementation is intentionally stricter than JCS for text: it requires NFC strings and rejects non-NFC text rather than silently normalizing signed content. It also rejects unpaired UTF-16 surrogates.

Use parseStrictJson for wire bytes. It checks size, nesting, node count, JSON grammar, and duplicate object names (including escaped-equivalent names) before calling JSON.parse. verifySignedPacket accepts either a parsed packet object or raw JSON text and routes text through this parser. JavaScript objects cannot preserve duplicate source keys, so duplicate-key protection is only possible before object materialization.

## Signature and trust

- Ed25519 signatures cover the canonical unsigned envelope with the fixed HEAVENZFIRE\0PACKET-SIGNATURE\0V1\0 prefix.
- Packet hashes and packet IDs use distinct domain prefixes; signatures cannot be replayed as hashes or IDs.
- The trust registry key is the exact tuple [sender_id, key_id], not an ambiguous delimiter-concatenated name. A trusted entry must pin the exact chainId and epoch; revoked, unpinned, or absent keys fail closed.
- chain_id, epoch, sender_id, key_id, sequence, previous hash, packet type, payload, and issue time are all signed.

## Replay, rollback, and fork rules

A store must implement an atomic, linearizable accept(record) operation. For each (chain_id, sender_id), the first accepted packet must be sequence 1 with a null previous hash. Within an epoch, only seq = current.seq + 1 and prev_hash = current.packet_hash is accepted. A fork at the same sequence, replay, gap, or rollback is rejected. An epoch transition is accepted only to exactly current.epoch + 1, at sequence 1 with a null previous hash; the keyring must independently authorize the new epoch. Old epochs are rejected after transition.

The included InMemoryChainStore is a test/development adapter only. It retains one head per sender, not an unbounded set of packet IDs, and has a configurable sender cap (default 10,000). It is not durable, cross-process, or distributed. Production requires a durable atomic compare-and-append/checkpoint implementation with authenticated backup/restore and externally protected checkpoints. A single in-memory head cannot prevent rollback if an attacker can restore or rewrite the entire store.

## Fail-closed behavior and limits

Malformed inputs, invalid signatures, untrusted/revoked keys, scope mismatch, clock errors, and store failures return {ok:false, reason} rather than escaping as uncaught verifier exceptions. Callers must treat every non-ok result as rejection. Time checking is bounded by the caller-supplied clock and skew; it is not trusted timestamping. Key enrollment, rotation ceremony, revocation distribution, durable multi-host consensus, transport confidentiality, and runtime integration are outside this module.

## Tests

Run:

```sh
node --test UnifiedField/QuantumLab/signed-packet-auth.test.cjs
```

The adversarial suite covers canonicalization, duplicate-key parsing, malformed JSON, Unicode policy, identity binding, signature and payload tampering, untrusted/revoked keys, scope mismatch, replay, rollback, gaps, forks, epoch transition, concurrent submissions, bounded state, and storage failure.