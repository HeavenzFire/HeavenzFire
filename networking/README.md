# W6-4 — PeerLink networking architecture

**Status:** design + reference outbox implementation; not a deployed mesh.
**Scope:** offline/online quantum-classical hybrid networking for bounded HeavenzFire fractal nodes.
**Branch:** `worker/W6-4-peerlink-networking`

## 1. Goals and invariants

- Local-first: LAN/direct paths preferred; Internet relays are optional and never required for local operation.
- Identity is cryptographic, not an IP address, DNS name, relay account, or transport connection.
- No telemetry, advertising identifiers, third-party analytics, or silent peer discovery uploads.
- Store-and-forward is durable, bounded, replay-safe, expiry-aware, and explicitly reports delivery state.
- A disconnected peer is **offline/unknown**, never silently promoted to online.
- No node receives shell, filesystem, or administrative authority merely by joining the mesh.
- Quantum-classical hybrid means classical networking plus post-quantum cryptographic primitives; it does not mean quantum hardware or quantum-secure physics.

## 2. PeerLink mesh

### Node identity and membership
Each node has:
- random stable `node_id` (UUIDv4 or 128-bit CSPRNG value; not derived from hardware);
- one or more signing keys, held in OS keystore/TPM where available, otherwise encrypted local key vault;
- explicit trust record: `pending | trusted | blocked | revoked`;
- capabilities granted per peer and per service, default deny;
- monotonically increasing identity/key epoch and signed rotation/revocation statements.

Pairing is out-of-band and user-confirmed: QR containing a short-lived challenge, local display-code comparison, or administrator-signed invitation. The invitation binds node ID, public-key fingerprint, expiry, intended audience, and allowed capabilities. Never trust a peer solely because it is on the same LAN.

### Topology and routing
Use a small overlay with a control plane and pluggable data transports:
1. Direct LAN: mDNS/DNS-SD discovery, then authenticated QUIC/TLS connection.
2. Direct WAN: ICE connectivity checks with STUN-derived candidates; use IPv6 global addresses when policy permits.
3. Hole-punched path: coordinated UDP hole punching via an explicitly configured rendezvous service. Rendezvous sees temporary routing metadata only; it cannot decrypt payloads.
4. Relay fallback: TURN-like encrypted byte relay or self-hosted relay. Relay is an untrusted packet forwarder and cannot mint identity, authorize capabilities, or acknowledge application delivery.
5. Offline: durable encrypted outbox; reconnect triggers bounded delivery retries.

Do not promise universal NAT traversal. Symmetric NAT, carrier-grade NAT, restrictive enterprise firewalls, and UDP-blocking networks may force relay or remain unreachable. Offer a self-hostable relay and a manual endpoint/import path. Relay use is visible and policy-controlled.

### Routing policy
- Prefer direct LAN, then direct IPv6/WAN, then hole-punched UDP, then approved relay.
- Keep path selection separate from peer authorization.
- Authenticate the peer after every new transport establishment.
- Enforce per-peer byte, connection, queue, and rate limits.
- Avoid broadcast flooding: use bounded fan-out, hop limits, message IDs, and duplicate suppression.
- Never expose a peer's private address book to other peers.

## 3. Message envelope and delivery semantics

Canonical signed envelope fields:
`protocol_version, message_id, sender_node_id, recipient_node_id, sender_key_epoch, created_at, expires_at, content_type, ciphertext, signature`.

- `message_id`: 256-bit random identifier; uniqueness enforced by durable receiver deduplication.
- `ciphertext`: application payload already AEAD-encrypted end-to-end; relay/outbox must not receive plaintext.
- Signature covers canonical encoding of every field except signature.
- Include protocol version, recipient, expiry, and key epoch in authenticated associated data.
- Receiver verifies signature, trust/revocation state, recipient, time bounds, size limits, and replay/dedup state before dispatch.
- Delivery states: `queued`, `attempting`, `accepted_by_peer`, `processed`, `expired`, `rejected`, `dead_letter`. Transport ACK is not an application-level processed ACK.
- At-least-once transport + idempotent consumer is the default. Exactly-once effects are not claimed; applications must use message ID as an idempotency key and commit effect + dedup record atomically.

## 4. Offline queueing

Use a local SQLite outbox (or equivalent transactional store):
- persist opaque ciphertext only; keep routing metadata minimal;
- unique primary key on message ID;
- expiry timestamp and bounded maximum message size;
- lease-based claims so crashes do not strand in-flight records;
- exponential backoff with jitter, capped attempts, and dead-letter inspection;
- per-peer quotas, global disk quota, and oldest-expiring-first eviction only with explicit policy;
- authenticated acknowledgements; delete only after verified peer acceptance, retain a separate application receipt when processing proof is required;
- backup/restore must preserve message IDs and prevent replay after restore (persist a monotonic node epoch or dedup watermark).

The reference module in `networking/peerlink_outbox.py` implements a minimal SQLite lease/expiry/dedup core. It does not encrypt data, sign envelopes, open sockets, or implement delivery.

## 5. PQ-TLS / cryptographic channel plan

Use a maintained TLS 1.3 stack with an explicitly negotiated hybrid key exchange when both peers support it:
- hybrid key establishment: X25519 + ML-KEM-768 (or a currently standardized, library-supported equivalent);
- transcript-bound negotiation; fail closed if policy requires PQ and the peer negotiates classical-only;
- certificate/identity signatures: classical Ed25519/ECDSA plus ML-DSA-65 during migration where the selected stack supports interoperable dual/composite authentication;
- use TLS 1.3 AEAD suites (for example AES-256-GCM or ChaCha20-Poly1305) with standard nonce discipline;
- do not invent a custom TLS cipher suite, KEM combiner, signature container, or wire protocol.

Important distinction: ML-KEM key establishment protects session-key establishment; it does not by itself authenticate the peer. Authentication must bind the negotiated key exchange to the pinned/trusted peer identity and approved signature policy. The exact hybrid group and certificate/signature profile must be selected from the deployed TLS library's documented interoperable support and tested against another independent implementation before production.

### Migration
1. Inventory every identity, transport, certificate, backup, and long-lived encrypted object.
2. Add algorithm agility and explicit crypto-policy versions to peer records.
3. Deploy hybrid-capable clients in observe/compatibility mode; record only local negotiation outcomes, never centralized telemetry.
4. Pair/rotate peers with hybrid-capable credentials; preserve classical fallback only where policy explicitly permits.
5. Enforce hybrid-only for high-sensitivity peer groups after interoperability and recovery tests.
6. Re-encrypt long-lived data where forward secrecy or key-compromise exposure requires it; rotate relay credentials and signing keys.
7. Maintain a tested rollback path that does not silently downgrade a PQ-required peer.

## 6. Threat model and controls

| Threat | Control |
|---|---|
| Malicious LAN peer / spoofed discovery | Discovery is untrusted; pinned identity and signed pairing |
| NAT/rendezvous metadata exposure | Minimize metadata, short-lived candidates, self-hostable rendezvous |
| Relay compromise | End-to-end encryption; relay cannot forge signed envelopes |
| Replay / duplicate delivery | Random message ID, durable dedup, expiry, key epoch |
| Queue tampering | AEAD envelope verification and signature verification before dispatch |
| Disk exhaustion | Per-peer/global quotas, message-size cap, expiry and backpressure |
| Stolen node | Revoke identity epoch, rotate keys, invalidate sessions, restore from trusted backup |
| Downgrade | Signed policy; PQ-required mode rejects classical-only negotiation |
| Compromised peer | Default-deny capabilities, per-service sandbox, rate/byte quotas, rapid revocation |
| Clock skew | Bounded skew policy; monotonic local scheduling; quarantine implausible timestamps |

## 7. Operational states and observability

Expose local, user-visible status only:
- `online_direct`, `online_relayed`, `offline`, `unknown`, `revoked`;
- last successful authenticated handshake timestamp;
- queued count/bytes and oldest message age;
- retry/dead-letter counts;
- negotiated crypto profile and peer key epoch.

No heartbeat is proof of current reachability beyond its observation time. Do not upload these measurements to a central service.

## 8. Acceptance gates

- Unit tests: duplicate IDs, expiry, lease recovery, ACK ownership, retry scheduling, malformed inputs.
- Integration tests: LAN direct, IPv6, symmetric NAT relay fallback, UDP blocked, offline/online transitions.
- Security tests: forged discovery, wrong identity, replay, expired message, revoked key, downgrade, relay tampering.
- PQ tests: hybrid negotiation with independent implementations, classical-only rejection under PQ-required policy, certificate/key rotation and backup recovery.
- Chaos tests: process crash during claim/ACK, clock skew, disk full, relay loss, packet loss/reordering.
- Release gate: no production claim until tests run on supported operating systems and at least two independent network paths.

## 9. Explicit non-claims

This branch contains architecture and a reference durable outbox only. It does not yet provide a running PeerLink daemon, NAT traversal implementation, TURN/STUN service, QUIC listener, cryptographic envelope implementation, PQ-TLS interoperability proof, mobile support, or Muse verification. Those remain separate implementation and verification tasks.
