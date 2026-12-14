# HTAS Level 5 — Resonant Clocking and Energy Recovery

**Status:** analytical scenario model implemented; physical hardware validation not performed.

## Scope

Level 5 introduces a reproducible software model for comparing a conventional
clock-load energy baseline with a hypothetical resonant energy-recovery
scenario. It does not synthesize a clock, alter CPU frequency, drive an LC
network, or claim that an agent orchestrator can implement resonant clocking
through software alone.

The model lives in
`UnifiedField/QuantumLab/resonant-clocking-model.cjs`. Run its tests with:

```sh
node --test UnifiedField/QuantumLab/resonant-clocking-model.test.cjs
node UnifiedField/QuantumLab/resonant-clocking-model.cjs
```

Optional scenario inputs use `--workers=1000`,
`--tasks-per-worker=1000`, `--clock-transitions-per-task=1000`,
`--gate-capacitance-f=1e-15`, `--supply-voltage-v=1`, and
`--resonator-q=10`.

## Equations and conventions

For this scenario, a complete capacitive charge/discharge event uses the
conventional dynamic-energy approximation:

`E_baseline = N × C × V²`

The stored energy at peak voltage is `½CV²`; the `CV²` convention here
accounts for the full charge/discharge cycle's supply energy in a conventional
non-energy-recovering driver. It is not an energy-per-bit-flip universal.

The requested Q=10 comparison uses the explicit scenario assumption:

`loss_fraction = π / (2Q)`

`recovered_fraction = 1 − π / (2Q)`

At Q=10 this yields about 84.29% modeled recovery. This expression is not a
universal law for resonant clock networks. Actual efficiency depends on the
topology, loaded Q, drivers, clock sinks, parasitics, skew constraints and
control circuitry. The model labels the result as an analytical scenario,
not measured hardware performance.

## Example workload arithmetic

The default scenario sets 1,000 worker slots × 1,000 tasks per slot × 1,000
assumed clock transitions per task = 1,000,000,000 modeled transitions.
At 1 fF and 1 V, the toy load gives a baseline of 0.001 J. The Q=10 scenario
applies its assumed loss fraction to that baseline, giving a modeled saving of
about 0.0000008429 J and residual modeled loss of about 0.0000001571 J.
This is deliberately not
described as the energy used by 1,000 real agents: the transition count and
capacitance are hypothetical inputs, not observed CPU activity or a measured
clock-tree load.

## Measurement protocol

A hardware A/B study must use the same physical host, firmware, OS build,
power profile, workload, model/backend, concurrency, ambient conditions and
thermal starting range. Randomize baseline/candidate order; include warm-up
and repeated trials; record task completion and output parity; report median
and dispersion; and retain raw counter deltas and host metadata.

On Linux, collect per-package RAPL/powercap counters before and after each
trial, handling each counter's wrap independently. Record thermal-zone
identity and units. RAPL package energy includes more than clock distribution
and cannot identify clock-tree savings. Report it as whole-package energy
only. If suitable counters are absent, emit `NOT_MEASURED`; never substitute
this scenario model's joules for a sensor reading.

A true resonant-clock hardware experiment requires a supported clock
distribution design and instrumentation for clock-domain energy, timing,
skew, jitter, voltage and thermal behavior. It cannot be enabled by a Node.js
orchestration flag.

## Acceptance gates

1. Deterministic model and unit tests pass.
2. Model output includes all assumptions and a non-measurement status.
3. Workload event count is an explicit input, never inferred from worker count.
4. A separate host A/B benchmark records package-level measurements honestly.
5. No claim of physical resonant-clock savings is accepted without a hardware
   prototype and appropriate clock-domain instrumentation.
