# HeavenzFire Quantum Bridge

A dependency-free, local-first quantum circuit execution bridge for Unified Field.

## Capability

- Statevector simulation of H, X, Y, Z, RX, RY, RZ, CX and CZ gates.
- Bell-state and GHZ-state circuit builders.
- Seeded measurement sampling with reproducible shot counts.
- Explicit backend identity separating simulation from hardware.
- Canonical JSON SHA-256 fingerprints for circuits and execution artifacts.
- Bell-state simulator verification using statevector fidelity and sampled Z-basis correlation.
- No network calls, remote jobs, agent dispatch, worker registration, or hardware claims.

**Important:** this simulator is classical software modeling quantum circuit mathematics. It is not a physical quantum processor and does not demonstrate quantum speedup. Simulator Z-basis counts alone cannot certify physical entanglement; hardware validation requires suitable measurement settings and calibration.

## Requirements and execution

Python 3.10+; standard library only. No package installation required.

From this directory run:

    py -3.12 -m quantum_bridge health
    py -3.12 -m quantum_bridge bell --shots 10000 --seed 144
    py -3.12 -m quantum_bridge ghz --qubits 4 --shots 10000 --seed 144
    py -3.12 -m unittest discover -s tests -v

## Result contract

Every execution record includes a versioned schema, backend ID/version, execution kind, hardware flag, circuit and circuit SHA-256, shots, seed, counts, exact probabilities, statevector amplitudes, state norm and artifact SHA-256.

The artifact hash is SHA-256 over canonical JSON before the artifact_sha256 field is added. Identical circuit, simulator version, seed and shot count produce identical records.

## Unified Field integration boundary

QuantumBridge.health() and QuantumBridge.execute() are the initial in-process API. This increment is isolated from Orchestrator-33 and the worker dispatcher. A future adapter requires an explicit task contract, resource budget, approval gate and audit record.

## Physical hardware

No hardware provider is configured. The registry reports quantum-hardware as unavailable and fails closed when selected. A future provider adapter must preserve provider/job identifiers, device identity, calibration metadata, timestamps, measurement settings, raw counts and provider job status. It must never reuse the simulator backend identity.
