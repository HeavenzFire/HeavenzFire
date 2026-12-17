# Gyroid / fractal cell topology and signed ternary mode — proof boundary

## Mathematical model
The gyroid level set is G(x,y,z)=sin(x)cos(y)+sin(y)cos(z)+sin(z)cos(x)=0, triply periodic with period 2π in each coordinate. For δ>0, the reference implementation partitions embedded component coordinates into authority (G>δ), evidence (G<−δ), and execution/interface (|G|≤δ). This is a discrete graph embedding into a gyroid-derived level-set partition. It does not assert deployed services physically inhabit a minimal surface or that the scalar-field partition is itself a security proof.

Cross-channel graph edges require exact +1. -1 denies the edge; 0, missing, malformed, timeout, or exception abstains.

## Recursive cell contract
The same gate/coordinator/verifier contract version is required at component, service, industry-pack, and federation scales. A child names an existing parent and increments scale by exactly one. Missing contracts/parents abstain; inconsistent scale, duplicate identity, or Byzantine state deny. This checks declared hierarchies; it does not prove every production component has been instantiated as a cell.

## Signed ternary envelope
Every emitted decision is -1, 0, or +1 and HMAC-SHA256 authenticated over decision, reason, evidence SHA-256, provenance, nonce, sequence, issued/expiry/decision timestamps, policy version, cell identity, and scale. Composition is fail-closed: any verified -1 yields -1; otherwise any 0 or unverified input yields 0; only all verified +1 yields +1.

The verifier recomputes the evidence digest, checks the MAC and context bindings, freshness, and calls a separately supplied evidence-to-decision re-deriver.

**Cryptographic boundary:** HMAC is a symmetric message-authentication code used with caller-supplied test fixture keys. It is not an asymmetric digital signature and does not establish public identity or non-repudiation. No production keys, provisioning, rotation, revocation, hardware root, or production attestor are included.

## Durable replay and checkpoint
The reference replay store commits a SQLite nonce/sequence hash chain and compares it with a separately stored local checkpoint file. The signed cell coordinator composes the shared Gate result, gyroid route result, and replay result before signing a cell-bound envelope. Signed composition accepts only independently verified envelopes. A reference effect executor requires verified signed +1 and passes the signature as the adapter idempotency decision hash; the adapter itself must implement atomic apply-once semantics. Reopening preserves replay state; restoring only the database to an earlier snapshot is detected. The checkpoint is a separate file on the same host, not an independently controlled remote/hardware anchor. An attacker able to roll back both files can evade this model; cross-host consensus is not implemented.

## Metrics and fault behavior
The graph model reports node/edge count, reachability ratio, maximum internally vertex-disjoint healthy path count through cells explicitly assigned the verifier or independent_verifier role, mean/maximum load ratio, and bounded graph-distance blast radius. Routing orders healthy neighbors by utilization and abstains on saturated or malformed capacity/load. Tests sweep finite fault masks and require no ALLOW when source or target is unavailable. These are graph-model measurements, not measurements of deployed runtime. Path diversity is not independent failure-domain diversity unless operators deploy those paths independently.

## Pediatric adapter
The pediatric evaluator applies FAP-first/consent/eligibility rules, maps the result into the shared Gate evidence contract, then signs the shared gate decision with cell identity and scale. HMAC and attestors are injected test fixtures. No production trust root is configured. Payment remains disabled.

## Proof status
- Implemented: gyroid scalar field, three-band routing classification, cross-channel gate checks, recursive cell contract validation, HMAC envelope, ternary composition, SQLite replay plus local checkpoint, and pediatric shared-gate adapter.
- Tested: periodicity, channel partition, routing abstention/denial, recursive contract consistency, composition over all 27 triples, signature/evidence/cell/scale tampering, stale signatures, replay after store recreation, database rollback against checkpoint, and pediatric FAP adapter.
- Not proven: physical TPMS embedding, global topology of all live services, universal enforcement across all authorization paths, Byzantine consensus, host compromise resistance, rollback if both DB and checkpoint are restored, independent key custody, production identity, or atomic binding to arbitrary external side effects. The effect executor is a contract boundary only; no production adapter is supplied.
- Formal proof: none. Code and tests establish executable reference properties only.


## Sophia local transport update
A MessagePort-based request/response adapter is implemented for a locally supplied port. It verifies the response through an injected verifier, binds request ID, times out to abstain, and contains no network API. It is not wired to a native-messaging host or a running coordinator process. Sophia messages now require a signed ternary envelope with evidence digest, policy version, cell ID, scale, provenance, algorithm, and signature; production verification remains unavailable by design. IndexedDB restart behavior has a mock-backed unit test, not a real Chrome process-termination test.
