# HeavenzFire Abundance Engine v0.1

A deterministic decision-support engine for examining how declared supply can be distributed across declared demands. It provides weighted max-min water filling and a supply-frontier sweep.

## Run

From the repository root with Python 3.12+ (standard library only):

    python -m abundance_engine.run --scenario examples/abundance-engine-baseline.json --output artifacts/abundance-engine-baseline.json
    python -m unittest tests.test_abundance_engine -v

## Model

Each recipient declares non-negative demand and a positive allocation weight. The engine progressively raises a common allocation level; each recipient receives the lesser of its demand and its weight times that level. Recipients whose demand caps are reached leave the active set. The process stops when declared supply is exhausted or all demands are met.

The result is deterministic, recipient-order independent, demand-capped, and conservative. It reports supply, demand, allocated quantity, unmet demand, unused supply, coverage, and recipient-level service fractions. A sweep repeats the calculation across explicitly declared supply multipliers.

## Boundaries

- The example uses synthetic resource units; it is not a measurement or forecast.
- One fungible resource is modeled at a time. Transport networks, storage, time, prices, substitution, and real-world constraints are not modeled.
- Weights are explicit policy inputs. The engine does not decide who deserves priority and must not silently set weights for real communities.
- No personal data, external services, sensors, or infrastructure controls are used.
- Decision support only; not an autonomous allocator, public-utility controller, financial model, or emergency system.
- Before real use, define units and provenance, validate input data, review allocation policy with affected stakeholders, conduct independent tests, and keep a human accountable for every decision.

## Next gates

1. Randomized property tests and an independent reference implementation.
2. Sensitivity analysis for policy weights and supply uncertainty.
3. Benchmarks on representative, permissioned datasets with provenance.
4. Human-factors review before any decision-support pilot.
