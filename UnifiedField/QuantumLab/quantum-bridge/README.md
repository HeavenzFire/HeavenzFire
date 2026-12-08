# HeavenzFire Quantum Bridge

A local-first quantum circuit execution bridge for Unified Field. Its reference statevector provider is dependency-free; Qiskit Aer is an optional provider.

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

Python 3.10+ for the dependency-free statevector provider. Qiskit Aer requires the isolated dependencies in `UnifiedField/quantum/requirements.txt` and the Windows setup documented in `UnifiedField/quantum/README.md`.

From this directory run:

    py -3.12 -m quantum_bridge health
    py -3.12 -m quantum_bridge bell --shots 10000 --seed 144
    py -3.12 -m quantum_bridge ghz --qubits 4 --shots 10000 --seed 144
    py -3.12 -m unittest discover -s tests -v

## Result contract

Every execution record includes a versioned schema, backend ID/version, execution kind, hardware flag, circuit and circuit SHA-256, shots, seed, counts, probabilities derived from the returned provider data, and artifact SHA-256. The statevector provider additionally returns exact statevector probabilities, amplitudes and state norm; the Aer shot-based adapter marks the statevector unavailable rather than inventing one.

The artifact hash is SHA-256 over canonical JSON before the artifact_sha256 field is added. Identical circuit, simulator version, seed and shot count produce identical records.

## Shared provider registry

The public `quantum_bridge.QuantumBridge` facade uses a common provider contract:

- `statevector-simulator`: dependency-free statevector simulation.
- `qiskit-aer`: optional adapter to the existing `UnifiedField/quantum/bridge/api.py` implementation.
- `quantum-hardware`: always reported unavailable until a real hardware provider is explicitly configured.

The optional Aer adapter is loaded lazily through the registry. If Qiskit/Aer is absent or its native runtime cannot load, the reference simulator remains available and the Aer provider is reported unavailable. Selecting an unavailable provider fails closed; no fallback silently changes the requested backend.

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

CLI selection is also explicit:

```powershell
py -3.12 -m quantum_bridge health
py -3.12 -m quantum_bridge bell --backend qiskit-aer --shots 4096 --seed 144
```

## Unified Field orchestration boundary

The local 16-role orchestrator exposes an authenticated quantum job API at `/api/quantum/health` and `/api/quantum/execute`. It invokes the fixed `UnifiedField/quantum/quantum_runner.py` entrypoint with a bounded JSON request; it does not execute model-generated code. See `QuantumLab/README-16-ROLE-ORCHESTRATOR.md` for the request contract and limits.

This is an integration point for higher-level Orchestrator-33/Pantheon control logic; it does not claim that the 16-role DAG is 33 independent quantum agents. The API is loopback-bound by the existing orchestrator, requires its bearer authentication when configured, and serializes quantum execution to one active job.

## Physical hardware

No hardware provider is configured. The registry reports quantum-hardware as unavailable and fails closed when selected. A future provider adapter must preserve provider/job identifiers, device identity, calibration metadata, timestamps, measurement settings, raw counts and provider job status. It must never reuse the simulator backend identity.
