# AZRAEL Observatory — implementation boundary

## Purpose

A local, falsifiable observation sandbox built on the existing AZRAEL CF-001
registry and the UnifiedField QuantumLab. The 72-node geometry is a
mathematical coordinate scaffold, not an attractor, detector, or containment
mechanism for external beings.

## Existing systems reused

- `azrael-cf001/core.cjs`: 72 + 72 historical/textual name records, simulation
  state, and a SHA-256 JSONL event chain.
- `public-interest-resilience/evidence-ledger.cjs`: separate provenance-aware
  evidence ledger. Simulation records must never be imported as public events.
- Existing QuantumLab/Observatory: physical-measurement provenance,
  calibration, uncertainty, and the EXP-001 instrumentation boundary.
- Existing local-first UnifiedField architecture: explicit isolation and
  human-reviewed conclusions.

## First implementation slice

- `observatory.cjs`: deterministic 72-point Fibonacci-sphere geometry,
  seeded synthetic control data, median/MAD comparison, provenance gates,
  and a parent-sensitive SHA-256 observation digest.
- `observatory.test.cjs`: deterministic geometry, reproducibility, null
  control, injected positive control, provenance rejection, and digest tests.

## Interpretation contract

- Synthetic values are labelled `simulated`; they are not sensor readings.
- A threshold exceedance means only a candidate statistical deviation.
- A deviation is not evidence of a supernatural entity, cause, intent, or
  external presence.
- Physical measurements require identified instruments, calibration records,
  units, timestamps, environmental context, uncertainty, and independent
  replication before analysis.
- Missing measurements remain missing. No imputation or fabricated sensor
  readings.
- Geometry and symbolic labels are organizational metadata only.

## Safety and execution boundary

This slice adds source and test definitions only. It does not start services,
run commands, access sensors, contact external systems, or make network
requests. Existing AZRAEL default-deny execution/network boundaries remain
authoritative. No autonomous action or external-world claim is enabled.

## Next gated stage

After review, tests can be run manually within the isolated local project.
Physical acquisition remains disabled until the instrument, calibration,
operator, and measurement protocol are explicitly identified and authorized.
