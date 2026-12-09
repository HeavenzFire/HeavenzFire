# HeavenzFire Quantum Emulator

A local-first quantum circuit **emulation runtime** for Unified Field. It provides a defined circuit contract, provider registry, deterministic execution metadata, and independent execution engines.

## Emulation architecture

- `statevector-simulator`: dependency-free pure-state emulation of H, X, Y, Z, RX, RY, RZ, CX and CZ gates.
- `qiskit-aer`: optional Qiskit Aer circuit emulation provider.
- Bell-state and GHZ-state circuit builders, seeded measurement sampling, canonical JSON SHA-256 fingerprints, and execution records.
- Provider selection is explicit. An unavailable provider fails closed; it is never silently replaced by another backend.
- `quantum-hardware` remains unavailable until an actual physical-device adapter is configured.

The project-level term is **emulation**: the runtime reproduces a declared quantum-circuit interface and its expected state/measurement behavior using classical compute. Individual engines may use statevector or density-matrix mathematical methods internally. This terminology does not imply physical qubits, quantum speedup, or a physical quantum processor.

## Requirements and execution

Python 3.10+ for the dependency-free statevector provider. Qiskit Aer is optional and uses the isolated dependencies in `UnifiedField/quantum/requirements.txt`.

From this directory:

    py -3.12 -m quantum_bridge health
    py -3.12 -m quantum_bridge bell --shots 10000 --seed 144
    py -3.12 -m quantum_bridge ghz --qubits 4 --shots 10000 --seed 144
    py -3.12 -m unittest discover -s tests -v

## Execution record contract

Every execution record includes a versioned schema, backend ID/version, execution kind, hardware flag, circuit and circuit SHA-256, shots, seed, counts, probabilities derived from provider data, and artifact SHA-256. The statevector provider additionally returns exact statevector probabilities, amplitudes and state norm; the Aer shot-based adapter marks the statevector unavailable rather than inventing one.

The artifact hash is SHA-256 over canonical JSON before the artifact hash field is added. Identical circuit, provider version, seed and shot count are expected to produce reproducible records where the provider guarantees seeded repeatability.

## Shared provider registry

The public `quantum_bridge.QuantumBridge` facade uses a common provider contract:

- `statevector-simulator`: dependency-free statevector emulation.
- `qiskit-aer`: optional adapter to `UnifiedField/quantum/bridge/api.py`.
- `quantum-hardware`: reported unavailable until a real hardware provider is explicitly configured.

```python
from quantum_bridge import QuantumBridge, bell_state_circuit

bridge = QuantumBridge()
print(bridge.health())
result = bridge.execute(
    bell_state_circuit(),
    backend="qiskit-aer",
    shots=4096,
    seed=144,
)
```

## Unified Field orchestration boundary

The local 16-role orchestrator exposes an authenticated quantum job API at `/api/quantum/health` and `/api/quantum/execute`. It invokes the fixed `UnifiedField/quantum/quantum_runner.py` entrypoint with a bounded JSON request; it does not execute model-generated code. The integration point is a classical orchestration layer for emulated circuit jobs, not a claim that the role DAG is a physical quantum system.

## Physical hardware boundary

No physical quantum hardware provider is configured. The registry reports quantum hardware unavailable and fails closed when selected. A future adapter must preserve provider/job identifiers, device identity, calibration metadata, timestamps, measurement settings, raw counts and provider job status. It must never reuse an emulation backend identity.
