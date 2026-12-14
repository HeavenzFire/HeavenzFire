# G6 independent cross-review: Unified Field atomic contract

Review target: PR #322, branch \`feat/unified-field-atomic-contract-v3\`.

Inspected files:
- \`src/unified-field/atomic-contract.cjs\`
- \`tests/unified-field-atomic-contract.test.cjs\`
- \`.github/workflows/unified-field-atomic-contract.yml\`

The test file contains 13 Node.js test cases. The workflow defines a Node.js
20/22/24 matrix. A configured matrix is not a passing run; this review did not
execute PR #322's workflow and does not claim its CI passed.

## Verified strengths

- Canonical JSON normalization rejects non-finite numbers, circular values,
  non-plain objects, and dangerous object keys.
- Packet payloads and attestations are SHA-256 hashed and HMAC authenticated.
- Verifier and adversary verdicts are role constrained and fail closed.
- Coordinator validates the initial state and sequential state transitions.
- Ledger records are linked and hash checked.
- The implementation explicitly discloses its in-memory, single-process
  durability and distributed-atomicity limits.

## Findings requiring hardening

### F1 — role identity is not equivalent to independent key custody

The coordinator and signing helpers receive a shared \`keys\` map containing
all actor secrets. Independence is checked using actor IDs, but the library
does not enforce separate signer processes or prevent a caller holding the
map from signing as generator, verifier, and adversary. The reference tests
construct all role keys in one process.

This is an integration boundary, not proof that the signatures are forged.
Do not treat the HMAC map as a multi-principal security boundary. A production
adapter should use per-role signing services or Ed25519 private-key isolation,
with the coordinator holding only public verification keys.

### F2 — evidence references are labels, not verified content bindings

The contract checks that evidence references are nonblank strings. It does
not resolve them, verify artifact digests, or prove that the verifier and
adversary reviewed the bytes represented by those references. The caller
must supply an external evidence resolver and bind each reference to a
content digest before treating the attestation as evidence of review.

### F3 — persistence and replay are process-local

The records, committed map, and task-head map are in memory. Restart loses
the sequence and replay state. The PR correctly discloses this; it remains
unsuitable as a durable multi-process coordinator without an external
transactional store and atomic nonce/sequence consumption.

### F4 — canonical arrays need sparse-array rejection

The normalizer uses \`Array.prototype.map\`, which preserves holes. JSON
serialization renders holes as \`null\`, creating a normalization ambiguity
between sparse arrays and explicit null elements. Reject sparse arrays and
unexpected enumerable array properties before signing.

## G6 adoption

G6 now binds each local worker evidence artifact to the SHA-256 digest of the
exact serialized durable task payload (\`task.goal\`), in addition to the
output digest. The parent verifies the payload digest against the queued task
before accepting the pilot result. The process pilot test asserts this
evidence-integrity result and the measured worker-registration count.

This adopts the useful content-binding principle without copying the
single-process HMAC coordinator or overstating role independence.

## Review disposition

PR #322 is a useful reference contract with explicit limits. It is not yet a
production security boundary for independent roles or durable distributed
state. Recommend retaining its reference scope while implementing isolated
signers, content-addressed evidence resolution, sparse-array rejection, and
durable replay state in the appropriate integration layer.


## G6 cross-check of the underlying durable lease registry

The G6 pilot uses \`UnifiedField/LocalOrchestrator/worker-lease-registry.cjs\`.
Independent source inspection found that \`withLock\` serializes every mutation
through one filesystem lock and, while holding it, each operation reads the
entire JSONL log and reconstructs worker/task projections before appending
and fsyncing. This O(history) replay inside a global critical section is a
direct architectural explanation for the observed 100-process contention.

G6 adopted a local mitigation: completion snapshots are no longer taken
before every worker claim. Workers now use bounded exponential idle backoff
and check global completion at most twice per second while idle. This is
traffic reduction only; the global lock remains a known bottleneck.


### F4 reproducer

The normalization collision can be demonstrated directly:

\`\`\`js
const sparse = Array(1);
canonical(sparse) === canonical([null]); // true: both serialize as "[null]"
\`\`\`

This is a canonicalization ambiguity, not by itself proof of an exploitable
authorization bypass. Reject sparse arrays and unexpected enumerable array
properties before relying on canonical bytes as a protocol security boundary.
