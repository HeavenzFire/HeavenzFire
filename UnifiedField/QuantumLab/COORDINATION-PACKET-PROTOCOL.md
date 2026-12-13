# Coordination Packet Protocol v0.1

Status: v0.2 integrated proposal ledger. The 16-role runner now creates a versioned PROPOSE packet for each non-empty role output. When checkpoint persistence is enabled, the runner writes packet and event records through the protocol's exclusive, fsync-backed JSONL journal and verifies the ledger before accepting the quality gate. These packets remain proposals: the runner does not self-certify, independently verify, adversarially clear, or commit them. PeerLink dispatch and authenticated process identities remain deferred.

## Contract

- Packets use the versioned \`heavenzfire.packet.v1\` schema.
- Packet hashes are SHA-256 over canonical JSON with \`packet_hash\` excluded.
- Canonicalization sorts object keys and preserves array order. Undefined values, non-finite numbers, and non-plain objects are rejected.
- Packet IDs are unique within a ledger run. Logical ticks are strictly increasing; every accepted event consumes the next sequence.
- A submitted packet must be a PROPOSE packet in PROPOSED state, owned by its submitting generator, and associated with the ledger's run ID.
- Dependencies must already be committed. A missing or incomplete dependency fails closed.
- Generator, verifier, adversary, coordinator, and recovery roles have separate transition authority.
- Commit requires a verifier attestation, adversarial challenge pass, explicit coordinator authorization, available budget, zero unresolved critical findings, and an evidence reference.
- Recovery preserves prior packet records and requires a new packet ID and incremented attempt number.
- Ledger events are hash chained. With `journalPath`, each event is appended to a JSONL journal and `fsync`ed before the operation returns.
- A sibling `.lock` file is acquired exclusively for one writer. A second writer fails closed; a stale lock after a crash requires operator inspection before removal.
- Restart uses `resume: true`, verifies the entire journal, replays packet and transition events, and reconstructs task state. A truncated final record or hash/sequence mismatch blocks resume.
- File permissions are created as owner-only where supported. Hash chaining detects accidental or partial tampering; it does not provide authenticated actor identity, signatures, remote immutable storage, or protection against an attacker who can rewrite the entire ledger.

## State transitions

\`PROPOSED -> VERIFYING -> VERIFIED -> CHALLENGING -> CHALLENGE_PASSED -> COMMITTED\`

Failure paths:

- \`VERIFYING -> REJECTED -> RECOVERY -> PROPOSED\`
- \`CHALLENGING -> REJECTED -> RECOVERY -> PROPOSED\`
- Any nonterminal pre-commit state may enter RECOVERY.

The module intentionally does not permit an agent to self-certify or commit its own proposal.

## Files

- \`coordination-packet-protocol.cjs\`: canonicalization, packet validation, logical clock, state transition guards, and in-memory hash-chained ledger.
- \`coordination-packet-protocol.test.cjs\`: negative and positive contract tests.

## Deferred integration

1. Bind actor IDs to authenticated process identities and capability-scoped credentials.
2. Add atomic/idempotent side-effect dispatch and an outbox/inbox protocol.
3. Integrate the verifier and LOKI interfaces without granting them mutation or release authority.
4. Connect independent verifier and LOKI attestations to packet transitions without granting either role commit authority.
5. Add remote journal replication or immutable retention only after local durability and recovery tests pass.
