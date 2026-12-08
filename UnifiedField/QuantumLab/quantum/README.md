# HeavenzFire Quantum Bridge

Version 0.1.0. Python 3.10+; standard library only.

## Purpose

An independently executable quantum experiment package with a versioned Python
API, explicit backend identities, bounded serial execution, reproducible records,
and SHA-256 provenance. It is designed to be called by Unified Field through its
public API rather than by importing simulator internals.

## Package

- `bridge/api.py`: health, compile, execute, measure, analyze, verify, attest.
- `bridge/backend_registry.py`: explicit backend registry.
- `bridge/scheduler.py`: bounded, serial in-process execution queue.
- `circuits/`: Bell, GHZ, and variational examples.
- `backends/simulator.py`: pure-Python statevector simulator.
- `backends/hardware.py`: fail-closed placeholder; no provider configured.
- `experiments/`: experiment records and SHA-256 provenance.
- `geometry/`: classical gyroid field and plan-only graph utilities.

## Run

From the QuantumLab directory:

```powershell
python -m unittest discover -s quantum/tests -v
python -m quantum health
python -m quantum bell --shots 1024 --seed 369 --output quantum/results
```

## API

`from quantum.bridge.api import health, compile, execute, measure, analyze, verify, attest`

The circuit schema is `heavenzfire.quantum.circuit.v1`. Simulator bounds are
1–12 qubits and 256 gates. Measurement shots are bounded to 1–1,000,000.
The simulator reports `execution_mode='simulation'`; hardware is unavailable
and fails closed until a real provider adapter is configured and tested.

## Multi-session coordination

Use the sibling `coordination/shared_registry.py` when multiple local GPT/agent
processes need to coordinate work. The quantum scheduler above is only an
in-process queue; it is not a cross-session lock or shared task ledger.

## Scientific limits

The simulator is a reference implementation, not a performance-optimized
simulator and not evidence of quantum advantage. The gyroid module computes a
classical implicit field and heuristic graph; it does not model a physical
quantum field or prove network connectivity. Hardware runs are never inferred
from simulator results.
