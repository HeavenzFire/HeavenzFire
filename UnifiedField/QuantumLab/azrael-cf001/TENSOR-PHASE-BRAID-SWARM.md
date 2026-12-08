# Tensor-Phase-Braid Swarm — Increment 004

## What this launches

A finite one-shot local simulation of 16 fixed logical analysis roles over the
existing 72-node composed geometry/braid graph and the existing gyroid mesh
planner. It performs no model inference, network requests, sensor reads,
subprocess creation, arbitrary code execution, task dispatch, or external action.

## Components

- `tensor-phase-braid-swarm.cjs`: tensor metadata mapping, bounded discrete
  Kuramoto-style phase coupling, bounded neighbor-diffusion signal model,
  and sixteen fixed logical role metric summaries.
- `tensor-phase-braid-swarm.test.cjs`: deterministic and boundary tests.
- `launch-tensor-phase-braid-swarm.cjs`: explicit one-shot report writer.

## Launch

```powershell
node --check .\tensor-phase-braid-swarm.cjs
node --test .\tensor-phase-braid-swarm.test.cjs
node .\launch-tensor-phase-braid-swarm.cjs
```

The launcher writes one timestamped JSON report under `reports`. It does not
start a persistent daemon or schedule recurring work.

## Interpretation

Phase order parameter, graph affinity, and diffusion energy are properties
of the selected mathematical simulation. They are not measured physical
phase-locking, energy, intelligence, or external entities. Compare with
baseline graph algorithms and physical instrument data before making any
performance or physical claim.
