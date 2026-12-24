# HTAS v1.3 — normative addendum and implementation boundary

**Status:** engineering addendum for review; not a complete IETF Internet-Draft and not a production certification.

This addendum records the corrections required before the proposed HTAS v1.3 material can be treated as normative. The full `draft-hive-htas-01.txt` source was not present in the repository, so this file must be reconciled into the canonical draft by its editor.

## 1. Ten-dimensional evidence geometry

A ten-component evidence vector belongs to `R^10`. After normalization it lies on the unit sphere `S^9`, not `S^10`:

```text
x ∈ R^10, x ≠ 0
x_hat = x / ||x||₂
x_hat ∈ S^9 ⊂ R^10
θ(x,y) = arccos(clamp(dot(x_hat,y_hat), -1, 1))
```

An `S^10` unit sphere requires eleven coordinates. Implementations MUST state the vector dimension and sphere dimension consistently.

Normalization discards magnitude. Therefore implementations MUST preserve and evaluate the original radial magnitude separately from angular distance. Missing, malformed, non-finite, zero-magnitude, or out-of-range evidence MUST NOT be interpreted as a clean vector.

No universal hard cutoff at dimension 19 is specified. High-dimensional implementations MUST empirically evaluate distance concentration, nearest-neighbor separation, calibration, and false-ALLOW behavior on their target workload. The reference core's default angular threshold is an illustrative starting value only; deployments MUST calibrate thresholds on held-out, representative evidence and publish false-ALLOW/false-DENY results.

**Admission invariant:** geometry is veto-only. It may reject or abstain, but it MUST NOT independently grant access. The existing ternary policy engine remains the sole admission authority. A geometry pass is not an ALLOW decision.

## 2. Replay protection and key rotation

The UF-TCP v0.3 reference library now enforces:

- A 96-bit nonce generated from 12 cryptographically secure random bytes.
- A maximum challenge lifetime of 5,000 ms.
- A default clock-skew tolerance of 1,000 ms.
- Explicit coordinator/worker/verifier key IDs and revocation checks.
- Worker result binding to the task ID, payload digest, nonce, output digest, and evidence digest.
- Two separately signed verifier attestations before ACCEPT, with distinct verifier identities, key fingerprints, execution IDs, and isolation IDs.
- Rejection of key reuse across coordinator, worker, and verifier roles.
- Atomic nonce consumption after successful independent verification.

Production deployments MUST provide a durable, shared, atomic replay store. The in-memory nonce store is for tests and single-process development only. Key custody, rotation, revocation distribution, and public-key trust roots must be independently administered.

A valid signature proves possession of a trusted signing key and integrity of signed bytes. It does not prove correct computation, process isolation, or hardware integrity.

## 3. Energy and thermal telemetry

Implementations MUST report energy and thermal telemetry as `NOT_MEASURED` when the host does not expose suitable counters. They MUST NOT substitute modeled watts, CPU frequency assumptions, or estimated temperatures for measured values.

Where available:

- RAPL/powercap energy counters MUST be sampled as monotonic counter deltas with documented counter-wrap handling. Multi-package hosts MUST retain and difference each package counter independently; summing raw counters before wrap handling is not conformant.
- Thermal-zone readings MUST preserve units and identify the source zone.
- Sampling cadence, sensor coverage, host model, kernel, and counter domain MUST be recorded.
- Energy per verified task MUST divide measured energy only by independently verified completed tasks.
- Missing counters, unsupported virtual machines, and unsupported operating systems MUST be reported as `NOT_MEASURED`.

When measured thermal headroom falls below 10% of the configured passive envelope `Tmax - Tamb`, admission pacing SHOULD contract the in-flight cap and queue work. It MUST NOT silently drop already admitted tasks. A requested DVFS target MUST be distinguished from a hardware frequency actually measured or controlled. This reference module does not control DVFS.

## 4. Network evidence boundary

A deterministic fault simulator is useful for reproducibility but is not evidence of real multi-host behavior. A multi-host claim requires independently running hosts, actual TCP or QUIC transport, authenticated peers, packet-level fault injection, and raw measurements.

A loopback TCP test proves only that the local operating system's socket stack was exercised. It does not prove WAN behavior, QUIC behavior, cross-host key distribution, or resilience under real packet loss. `tc netem` results must be collected on an isolated Linux test network and include the exact impairment settings and recovery procedure.

## 5. Current reference implementation

The repository now contains:

- `UnifiedField/QuantumLab/uf-tcp-ed25519.cjs`: Ed25519 task/result/verifier attestation library.
- `UnifiedField/QuantumLab/uf-tcp-ed25519.test.cjs`: replay, signature, binding, key-separation, and audit-chain tests.
- `UnifiedField/QuantumLab/uf-tcp-transport.cjs` and `uf-tcp-transport.test.cjs`: actual mutual-TLS TCP framing and loopback socket tests, including peer rejection and bounded audit hooks.
- The TCP server requires an explicit synchronous peer-identity authorization callback; a certificate signed by the configured CA is not sufficient unless its fingerprint is allowlisted.
- `scripts/tc-netem-lab.sh` and `docs/UF-TCP-MTLS-TRANSPORT.md`: guarded Linux veth-only fault-injection instructions.
- `UnifiedField/QuantumLab/htas-v1.3-core.cjs`: ten-dimensional `S^9` evidence geometry, veto-only admission composition, RAPL/thermal sysfs reader, thermal pacing, and measured energy accounting.
- `UnifiedField/QuantumLab/htas-v1.3-core.test.cjs`: geometry, policy, measurement, thermal-pacing, and counter-wrap tests.

The reference core is not yet wired into an `HTASUnifiedEngine` empirical runner or tested across independent hosts. Mutual-TLS TCP framing is implemented and loopback-tested; multi-host routed tests, QUIC, a production durable replay store, hardware-rooted attestation, and a hardware DVFS controller remain outstanding. Those capabilities MUST remain unclaimed until implemented and measured.

## 6. Acceptance rules

A release report must distinguish:

1. Unit/conformance tests that ran and passed.
2. Simulated faults versus actual socket/network faults.
3. Measured hardware energy/temperature versus `NOT_MEASURED`.
4. Requested pacing/DVFS behavior versus observed hardware behavior.
5. A signed worker claim versus independently verified output.
6. A merged reference library versus a production-integrated deployment.

No production or Level 4 certification claim is justified solely by this addendum or its unit tests.
