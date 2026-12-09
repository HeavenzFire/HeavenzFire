# Gyroid/B3 topology control plane

This module adds an initialization-time routing heuristic and compact braid metadata to the FieldCore ternary policy layer.

## Separation of concerns

- `buildStaticManifold()` precomputes a periodic gyroid-inspired worker lookup table. Runtime routing is a bounded table lookup.
- `BraidTensorRegistry` stores a reduced Burau representation of three-strand braid words in fixed-width typed arrays.
- `hasDependencyCycle()` uses Kahn's algorithm for actual directed-acyclic-graph validation. A braid trace, writhe, or representation invariant is not a proof that a task graph is acyclic.
- `evaluateAdmission()` invokes the existing ternary policy first. DENY (-1) and ABSTAIN (0) return before topology is consulted; topology cannot promote either decision.
- `createSharedTaskLanes()` exposes coordinate lanes backed by one SharedArrayBuffer. It does not itself provide atomic publication, multi-producer coordination, or a worker scheduler.

## Mathematical and implementation limits

The gyroid field is the classical implicit function on periodic coordinates. The routing cost is a periodic Euclidean heuristic with a gyroid-field penalty; it is **not** an exact surface-constrained geodesic and does not solve a PDE. The lookup table is computed once at initialization.

The braid registry uses the reduced Burau representation of B3 over the finite field modulo 32749 with parameter t=2. It verifies the Artin Yang–Baxter relation, non-commutativity, and generator inverse cancellation. A finite-dimensional representation can identify distinct braid words, so it is metadata for causal ordering, not a complete braid-word identity oracle or a security boundary. The implementation does not calculate knot types, Hopf charge, vortex-core density, or physical fluid circulation.

The module does not claim zero allocation across the entire JavaScript runtime: the existing policy evaluator returns structured result objects, and the routing/braid adapter returns result objects. Typed-array storage avoids object-per-element state for the precomputed table and braid registers.

## Safety contract

- The existing `ternary-policy-engine.cjs` remains authoritative.
- Braid and geometry metadata are advisory and never authorize an action.
- The topology module does not dispatch work, perform I/O, grant capabilities, or replace signed approval/evidence requirements.
- A production multi-worker implementation must add and test atomic slot ownership/publication, per-task identity binding, capacity/overflow handling, and durable audit evidence before use for live dispatch.

## Tests

Run:

```sh
node --test UnifiedField/FieldCore/ternary-policy-engine.test.cjs UnifiedField/FieldCore/gyroid-braid-engine.test.cjs
```
