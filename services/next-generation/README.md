# Next Generation Integration — Wave 6

**Status:** integration branch. This layer integrates existing subsystems; it does not replace Unified Field.

## Execution model

Every numerical body or quantum path is **EMULATION, NOT SIMULATION**. The system runs on classical hardware. No physical actuation, quantum hardware, live AI provider independence, clinical prediction, telemetry, advertising, data extraction, or external network dependency is introduced.

## Subsystems

### Embodied Council
Reuses the existing Einstein-inspired avatar rig without changing its identity boundary. One persona and one digital skeletal body (53 articulated body/hand joints) are registered. Bounded hand gesture, joint rotation, face-channel and neutral-pose actions are recorded with actor, timestamp, inputs, success/failure and body-state digest. Mesh rendering, skinning, real-time animation and physical actuation remain unimplemented.

### Consensus engine
Integrates the existing Agent 13 module. A measured throughput fixture creates 768 synthetic reviewer records, one round, and configurable dissent. Live model minds = 0. Synthetic identities do not prove 768 independent minds, providers, or execution environments. Runtime seconds are measured; 0.44 seconds is a target, not an assumed result. Dissent produces ABSTAIN under the existing disagreement policy.

### Quantum harness — Lane 2 evidence consumed
- Source branch: feat/quantum-output-recreation-zachary-dakota-hulse
- Source commit: eac75fe7da731845b34460017d138119aeb76b6b
- scaling_results.json blob SHA-1: 112e295ff1c2e2e3aa7fb46d921ae6a0e73f595e
- 45/45 initial-screen rows executed: n=8,12,16,20,24; three families; seeds 11,22,33.
- Ternary: 0 ALLOW, 3 ABSTAIN, 42 DENY.
- Candidate slower than heuristic in 43/45 rows; slower than exact classical enumeration in 45/45.
- Median candidate/heuristic runtime ratio 2.614933; candidate/exact ratio 17.079818.
- At n=12: candidate exact-optimum hits 0/9; classical heuristic exact-optimum hits 9/9.
- Confirmatory minimum: 30 seeds per family/scale cell; current 3 seeds per cell are insufficient.
- Exact statevector is classical exponential work. No quantum hardware was used. Quantum advantage is not demonstrated.

### PBPK service
Adds local HTTP endpoint POST /v1/pbpk/emulate. It invokes the existing deterministic PBPK model through a standard-library Python adapter and returns model metrics plus SHA-256 output digest. Results are not human measurements or clinical predictions. This is a local model endpoint, not a deployed service.

### Provenance
The integration ledger records actor, timestamp, inputs and input digest, output digest, repository, branch, commit, PR URL, workflow-run URL, previous hash and record hash. It reports exact complete/total counts without rounding upward. The current adapter uses an in-memory hash chain; it is not durable, signed, externally timestamped or independently anchored. Production requires a reviewed append-only durable adapter and trusted signer/time source.

## API
- GET /health
- GET /v1/personas
- POST /v1/personas/einstein-inspired-ai-persona/actions (bounded body action with result/failure evidence)
- POST /v1/council/measure
- GET /v1/quantum/status
- POST /v1/pbpk/emulate

Bind to loopback when running locally. The module does not open a listener unless the caller explicitly starts the returned server.

## Migration path
1. Keep Unified Field as the substrate and preserve its task/approval contracts.
2. Mount the next-generation API as an opt-in adapter, not a replacement control plane.
3. Migrate one persona at a time; require registered identity, body schema, action allowlist and per-action evidence.
4. Route consensus through Agent 13; authenticate provider identity and execution isolation before counting live model reviewers.
5. Consume Lane 2 benchmark outputs by immutable commit and blob digest; rerun confirmatory cells before any advantage claim.
6. Route PBPK requests through the local adapter; retain source model, units, inputs, solver parameters and output hashes.
7. Replace in-memory provenance with a durable compare-and-append store; verify recovery, concurrent writers, signer identity and trusted timestamps.
8. Enable production gates independently per subsystem. No global production flag may override a failed subsystem gate.

## Gate snapshot
| Subsystem | Gate | Evidence |
|---|---|---|
| Embodied Council | PARTIAL | Body/action contract; no renderer/mesh/physical actuation |
| Consensus | PARTIAL | 768 synthetic reviewer throughput; no 768 live independent minds |
| Quantum | FAIL for advantage | 45 initial rows; 42 DENY, 3 ABSTAIN, 0 ALLOW; confirmatory run outstanding |
| PBPK | PARTIAL | Executed local model endpoint; no clinical validity or deployment |
| Provenance | PARTIAL | Hash chain and completeness accounting; in-memory only, no external anchor |
| Overall next-generation | NOT PRODUCTION READY | Multiple subsystem gates remain partial/failed |

## Run
~~~sh
node --check src/nextgen/index.cjs
node --test tests/nextgen.test.cjs
python -m unittest tests.test_next_generation_pbpk_adapter -v
~~~
