# Hyper-Superset Validation Record — 2026-12-01

## Purpose
Run a bounded, evidence-first validation of the committed Unified Field registry and its integration contracts. This record does not assert that local Windows, Android, Ollama, Gateway, Orchestrator, or remote agents are online.

## Cloud CI gate
The pull-request workflow `.github/workflows/unified-field-cloud-core.yml` is expected to execute:
1. `node unified-field/uf.mjs validate`
2. `node unified-field/uf.mjs status` (committed source-path presence only)
3. `node unified-field/uf.mjs list`
4. `node --test unified-field/core/registry.test.mjs`

## Runtime acceptance gates (not established by cloud registry CI)
- Windows local orchestrator: live /health, role-list, one approved task, persisted ledger read-back after process restart.
- Android Termux agent: live local inference, bounded concurrency, ledger recovery, and failover to a second explicitly configured healthy backend.
- PeerLink: authenticated hub/client/worker handshake, task lease, real inference response, result read-back, and restart recovery.
- Gateway and API: authenticated request, invalid-token rejection, provider/model provenance, and no credential leakage in reports.
- Evidence ledger: append, chain verification, tamper detection, and interrupted-write recovery.
- Cross-component: one task traverses proposal -> explicit approval -> execution -> evidence record -> independent verification. A mock provider response does not satisfy live inference.
- Resource bounds: record CPU/RAM, concurrency ceiling, timeout/error behavior, and queue depth on both Windows and Android.

## Acceptance rules
A component is PASS only when the corresponding test actually runs and its raw result is retained. Source presence, a green registry test, a health endpoint alone, configured role names, and mocked tests do not establish end-to-end integration. Any unavailable host is recorded BLOCKED and testing continues through the GitHub-hosted path where possible.

## Known research boundary
Quantum-Interplay is a classical numerical simulation project. Passing matrix/Hamiltonian invariants validates the implementation against those checks; it does not demonstrate quantum hardware execution, quantum advantage, a multiverse, or new physical law.
