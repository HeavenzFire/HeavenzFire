# ADR-0005 — Gyroid-derived recursive cell fabric and signed ternary decisions

- Date: 2026-12-17
- Status: Accepted as a reference architecture and testable prototype; not a production deployment decision.

## Context
A multi-scale system needs explicit authority/evidence/execution separation, fail-closed routing, recursive contracts, provenance, and independently checked decision messages.

## Decision
Use the triply periodic gyroid scalar field as a deterministic embedding for a component graph:
G(x,y,z)=sin(x)cos(y)+sin(y)cos(z)+sin(z)cos(x).
For band width δ>0, map G>δ to authority, G<−δ to evidence, and |G|≤δ to execution/interface. This three-band mapping is an engineering partition over a gyroid level set, not a claim that a mathematical gyroid naturally has three labyrinth domains.

Every cross-channel edge requires exact +1. Recursively instantiated cells must carry matching gate/coordinator/verifier contract versions and parent/scale links. Signed ternary decisions use HMAC-SHA256 test-fixture authentication over decision, evidence digest, provenance, nonce/sequence, freshness, policy version, cell identity and scale. Composition is fail-closed. Durable replay uses a SQLite chain plus a separate local checkpoint file.

The pediatric adapter maps FAP-first policy outcomes into the shared Gate and signs the resulting decision; it does not authorize disbursement.

## Consequences
- Topology is executable and measurable in a deterministic graph model.
- HMAC fixture keys permit tamper/replay tests without production credentials.
- The local checkpoint catches database-only rollback, but is not a hardware/remote independent trust anchor.
- Real service routing, production public-key identity, and atomic side-effect adapters remain separate work.
