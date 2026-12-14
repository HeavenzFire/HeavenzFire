# W3-11 conformance and fault-injection matrix

This matrix is the minimum test contract for the fractal hierarchy. Tests must run against the exact branch commit and emit machine-readable results. Passing documentation review alone is not implementation evidence.

| ID | Area | Scenario | Expected invariant |
|---|---|---|---|
| ID-01 | Identity | Duplicate worker ID, same incarnation | Idempotent duplicate or explicit conflict; never two principals |
| ID-02 | Identity | Reincarnation after retirement | New incarnation; old credential rejected |
| ID-03 | Identity | Spoofed ID / invalid signature | Rejected and audited |
| CAP-01 | Parity | Same contract suite at five scales | Same interface surface; policy may deny with typed reason |
| CAP-02 | Delegation | Child requests capability parent lacks | Denied; no privilege amplification |
| SPAWN-01 | Lifecycle | Duplicate SpawnIntent | One child identity and one committed effect |
| SPAWN-02 | Lifecycle | Recursive fan-out/depth over limit | Admission rejected before resource allocation |
| SPAWN-03 | Lifecycle | Parent crash with live children | Bounded orphan grace; explicit reparent or quarantine |
| MEM-01 | Memory | Unauthorized tenant requests content | No metadata or content leakage beyond policy |
| MEM-02 | Memory | Concurrent causal writes | Deterministic multi-value/conflict policy; no silent LWW |
| MEM-03 | Memory | Revocation while replica offline | Tombstone wins on reconnect; no resurrection |
| MEM-04 | Memory | Merkle anti-entropy | Authorized replicas converge to same root |
| MSG-01 | Routing | Downward and upward route | Correct parent/child route with correlation preserved |
| MSG-02 | Routing | Duplicate delivery | One durable effect; repeated ack returns same result |
| MSG-03 | Routing | Hop limit / expired deadline | Dead-lettered; no execution |
| MSG-04 | Routing | Poison message | Quarantined; bounded retry |
| MSG-05 | Routing | Queue saturation | Backpressure; no unbounded memory growth |
| LED-01 | Ledger | Modify an event byte | Hash verification fails closed |
| LED-02 | Ledger | Delete middle event | Sequence/predecessor/checkpoint failure |
| LED-03 | Ledger | Truncate entire prefix | External trusted checkpoint detects rollback |
| LED-04 | Ledger | Replay verified log | Canonical projection digest matches baseline |
| CON-01 | Consensus | Duplicate votes by one identity | Counted once |
| CON-02 | Consensus | Correlated descendants vote as separate principals | Independence policy prevents vote multiplication |
| CON-03 | Consensus | Insufficient quorum / timeout | Abort event; no state transition |
| CON-04 | Consensus | Zach veto on protected proposal | Commit blocked and veto recorded |
| ISO-01 | Isolation | One quantum worker crashes | Siblings and parent continue; lease fenced |
| ISO-02 | Isolation | Cell receives malformed signed event | Cell quarantined; other cells unaffected |
| ISO-03 | Isolation | Tenant quota exhaustion | Tenant backpressure; no cross-tenant impact |
| FENCE-01 | Lease | Expired worker attempts completion | Rejected by fencing generation |
| FENCE-02 | Lease | Old process resumes after reassignment | Stale generation cannot mutate state |
| CAPACITY-01 | Scale | 16, 72, 250, 1,000 logical slots | Report slots separately from active processes and valid leases |
| EVID-01 | Evidence | CI artifacts missing digest or commit | Evidence bundle invalid |
| EVID-02 | Evidence | Muse reviews different commit | Review cannot satisfy approval gate |

## Required run metadata

Every test result records: test ID, suite version, repository, branch, exact commit SHA, base SHA, runtime/toolchain, deterministic seed, start/end UTC timestamps, result, assertion count, failure details, artifact digest and workflow run URL.

## Exit thresholds

- Zero identity spoofing, privilege escalation, cross-tenant access, stale-fence commits, ledger acceptance of tampered events, or unapproved protected transitions.
- 100% contract conformance for the five scale labels.
- Deterministic projection replay must match canonical digest exactly.
- Memory convergence and message idempotency must hold under retries, reordering, partitions and process restarts.
- Capacity results must disclose actual active processes, valid leases, logical slots, resource cost and latency distributions.
