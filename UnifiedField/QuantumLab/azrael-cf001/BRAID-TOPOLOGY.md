# AZRAEL Braided Topology — Increment 002

## Purpose

A deterministic, finite graph model for threaded strands, signed crossings,
transverse couplings, strand permutations, and simple braid fingerprints.
It complements the existing 72-node Fibonacci-sphere and gyroid-informed
mesh planners.

## Files

- `braid-topology.cjs`: pure braid graph constructor.
- `braid-topology.test.cjs`: Node test coverage.

## Default model

- 72 graph nodes = 3 strands × 24 layers.
- 23 signed crossing operations.
- 69 longitudinal strand edges.
- 72 transverse cyclic coupling edges.
- A final strand permutation, cycle decomposition, and writhe.

The crossing word uses signed adjacent-strand generators. Permutation and
writhe are descriptive fingerprints, not complete invariants of braid or
knot equivalence.

## Boundaries

Simulation and graph planning only. No sensor access, network operations,
task dispatch, automatic replication, summoning, external entity detection,
or physical containment. The model is useful for graph connectivity,
path continuity, routing experiments, signal placement, and visualization.

## Validation

From the AZRAEL CF-001 directory:

```powershell
node --check .\braid-topology.cjs
node --test .\braid-topology.test.cjs
```
