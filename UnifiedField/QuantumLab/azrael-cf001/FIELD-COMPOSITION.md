# AZRAEL Unified Field Composition — Increment 003

## Purpose

Compose the existing 72-point geometry, signed braid graph, and gyroid scalar
field into one deterministic 72-node graph. Each graph node carries its
geometric coordinates, braid strand/layer assignment, and gyroid field value.
Edges are the braid engine's longitudinal strand paths and transverse
layer couplings.

## Reused components

- `observatory.cjs`: 72-point Fibonacci-sphere coordinates.
- `braid-topology.cjs`: signed crossing sequence, strand permutation,
  longitudinal paths, and transverse coupling.
- `../tensor-gyroidial-topology.cjs`: existing gyroid scalar-field function.

## Default composition

- 72 nodes.
- 3 strands across 24 layers.
- 69 longitudinal edges.
- 72 transverse coupling edges.
- 141 total directed edges.

## Validation

```powershell
node --check .\field-composition.cjs
node --test .\field-composition.test.cjs
```

## Boundaries

Simulation-only. It does not access sensors, network peers, agents, or
external systems. It does not dispatch tasks, detect entities, or create
physical containment. Gyroid values are mathematical evaluations at mapped
coordinates; they are not measured physical fields.
