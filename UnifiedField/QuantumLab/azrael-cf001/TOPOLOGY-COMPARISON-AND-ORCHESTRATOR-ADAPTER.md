# AZRAEL topology comparison and orchestrator evidence adapter

## Comparative benchmark

Run from this directory:

    node --test .\topology-comparison.test.cjs
    node .\topology-comparison.cjs

The benchmark applies the same 36-node synchronous fixed-point update, initial
state, damping, tolerance, and iteration cap to three topologies: the
36-point gyroid-braid graph, a 36-node ring, and a 36-node complete graph.
It records convergence, degree statistics, state digests, and timing ranges.

This comparison isolates graph connectivity under one synthetic workload.
It does not establish general speed, energy, quantum, or physical advantages.
Runtime is machine- and load-dependent.

## Read-only 16-role evidence adapter

    node .\build-36-point-orchestrator-context.cjs .\reports\36-point-recursive-field-REPORT.json .\reports\topology-comparison-REPORT.json

The adapter verifies both report digests and the digest of all 36 point states.
It creates a compact evidence packet within the orchestrator's 350-character
goal budget, including matched topology baselines. Supply that packet as
context to a separately invoked 16-role run.

The adapter does not import, invoke, or modify the orchestrator. It does not
dispatch roles, make network requests, edit files, or authorize release.
The existing orchestrator remains unchanged.

## Verification

    node --check .\topology-comparison.cjs
    node --check .\build-36-point-orchestrator-context.cjs
    node --test
