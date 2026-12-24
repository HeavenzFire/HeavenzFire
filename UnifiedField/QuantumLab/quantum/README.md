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
- `backends/simulator.py`: pure-Python statevector reference simulator.
- `backends/emulator.py`: classical instruction-level quantum-interface emulator, using a classical statevector engine.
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
The simulator reports `execution_mode='simulation'`. The classical emulator is selected with `compile(circuit, backend='emulator')` and reports `execution_mode='emulation'`, its instruction count, and `physical_qubits=false`. It emulates the quantum circuit contract on classical hardware; it does not create physical qubits or establish quantum advantage. Hardware is unavailable and fails closed until a real provider adapter is configured and tested.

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


## Classical quantum emulation

Example:

```python
from quantum.bridge.api import compile, execute, verify
from quantum.circuits.bell_state import build as bell

compiled = compile(bell(), backend="emulator")
result = execute(compiled, shots=2048, seed=369)
assert result["execution_mode"] == "emulation"
assert result["emulation"]["physical_qubits"] is False
assert verify(result)["valid"]
```

The emulator provides a separate backend identity and an instruction-level
execution contract, while reusing the bounded classical statevector engine as
its numerical core. This is a software emulation environment, not physical
quantum hardware. The execution API revalidates compiled circuits and checks
their SHA-256 digest and backend version before dispatch.
