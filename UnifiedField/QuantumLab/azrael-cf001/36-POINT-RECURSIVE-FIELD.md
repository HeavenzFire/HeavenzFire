# 36-Point Recursive Gyroid–Braid Field

## Scope

A separate 36-node profile that preserves the existing 72-node baseline. It
combines a Fibonacci-sphere coordinate set, a 3-strand × 12-layer braid,
gyroid scalar evaluations, a gyroid-informed proximity mesh, three phase
channels, three coordinate-folding scales, and bounded synchronous state
refinement.

## Recursion semantics

The repeated update is a bounded fixed-point iteration, not unbounded
recursion or an infinite-running process. Each step updates all 36 scalar
states synchronously from the previous state and fixed gyroid baseline.
Execution stops when the maximum absolute state delta is at or below the
configured tolerance, or when the iteration cap is reached.

Defaults: 160 iterations, tolerance 1e-9, damping 0.65. The hard iteration
limit is 256. Invalid settings fail closed.

## Run

```powershell
node --check .\36-point-recursive-field.cjs
node --test .\36-point-recursive-field.test.cjs
node .\launch-36-point-recursive-field.cjs
```

Run all AZRAEL tests:

```powershell
node --test
```

## Evidence and boundaries

The launcher writes a uniquely named JSON report in `reports\`, including
graph, state, and report SHA-256 digests. The report records convergence,
iterations, final delta, and all 36 point states.

Local deterministic computation only. No network, sensors, subprocesses,
persistent workers, task dispatch, or external actions. The gyroid and phase
values are mathematical/synthetic outputs, not physical measurements,
quantum states, or evidence of physical synchronization. The 72-node profile
is unchanged and remains the baseline.
