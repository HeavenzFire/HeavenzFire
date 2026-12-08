"""Bounded JSON stdin/stdout entrypoint for the UnifiedField quantum providers."""
from __future__ import annotations

import json
import math
import os
import sys
import time
import uuid
from pathlib import Path
from typing import Any

# Keep native numerical runtimes bounded on the Windows local-model host.
for _thread_var in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS", "QISKIT_NUM_PROCS"):
    os.environ[_thread_var] = "1"
os.environ["OMP_DYNAMIC"] = "FALSE"

PROJECT_ROOT = Path(__file__).resolve().parents[1]
REFERENCE_ENGINE = PROJECT_ROOT / "QuantumLab" / "quantum-bridge"
sys.path.insert(0, str(REFERENCE_ENGINE))

from quantum_bridge import Circuit, QuantumBridge  # noqa: E402


MAX_INPUT_BYTES = 16_384
MAX_QUBITS = 12
MAX_OPERATIONS = 256
MAX_SHOTS = 100_000
BACKENDS = {"statevector-simulator", "qiskit-aer"}
SINGLE_QUBIT_GATES = {
    "h": "h", "x": "x", "y": "y", "z": "z",
    "rx": "rx", "ry": "ry", "rz": "rz",
}
TWO_QUBIT_GATES = {"cx": "cx", "cz": "cz"}


def _read_request() -> dict[str, Any]:
    raw = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
    if len(raw) > MAX_INPUT_BYTES:
        raise ValueError("request_too_large")
    value = json.loads(raw.decode("utf-8"))
    if not isinstance(value, dict):
        raise ValueError("request_must_be_json_object")
    return value


def _build_circuit(spec: Any) -> Circuit:
    if not isinstance(spec, dict):
        raise ValueError("circuit_must_be_object")
    qubits = spec.get("qubits")
    if isinstance(qubits, bool) or not isinstance(qubits, int) or not 1 <= qubits <= MAX_QUBITS:
        raise ValueError("qubits_must_be_integer_1_to_12")
    operations = spec.get("operations")
    if not isinstance(operations, list) or len(operations) > MAX_OPERATIONS:
        raise ValueError("operations_must_be_array_of_at_most_256_gates")
    name = spec.get("name", "orchestrator-quantum-job")
    if not isinstance(name, str) or not name.strip() or len(name) > 80:
        raise ValueError("circuit_name_invalid")
    circuit = Circuit(qubits, name)
    for index, operation in enumerate(operations):
        if not isinstance(operation, dict):
            raise ValueError(f"operation_{index}_must_be_object")
        gate = operation.get("gate")
        if gate in SINGLE_QUBIT_GATES:
            target = operation.get("target")
            if gate in {"rx", "ry", "rz"}:
                angle = operation.get("angle")
                if isinstance(angle, bool) or not isinstance(angle, (int, float)) or not math.isfinite(angle):
                    raise ValueError(f"operation_{index}_angle_must_be_finite")
                getattr(circuit, SINGLE_QUBIT_GATES[gate])(target, float(angle))
            else:
                getattr(circuit, SINGLE_QUBIT_GATES[gate])(target)
        elif gate in TWO_QUBIT_GATES:
            control, target = operation.get("control"), operation.get("target")
            getattr(circuit, TWO_QUBIT_GATES[gate])(control, target)
        else:
            raise ValueError(f"operation_{index}_gate_unsupported")
    return circuit


def execute(request: dict[str, Any]) -> dict[str, Any]:
    action = request.get("action", "execute")
    bridge = QuantumBridge()
    if action == "health":
        return {
            "schema_version": "heavenzfire.quantum-bridge-health.v1",
            "service": "unifiedfield-quantum-bridge",
            "timestamp_ns": str(time.time_ns()),
            **bridge.health(),
        }
    if action != "execute":
        raise ValueError("action_must_be_health_or_execute")
    backend = request.get("backend", "statevector-simulator")
    if backend not in BACKENDS:
        raise ValueError("backend_not_allowed")
    shots = request.get("shots", 10_000)
    seed = request.get("seed", 144)
    if isinstance(shots, bool) or not isinstance(shots, int) or not 1 <= shots <= MAX_SHOTS:
        raise ValueError("shots_must_be_integer_1_to_100000")
    if isinstance(seed, bool) or not isinstance(seed, int) or not 0 <= seed <= 2**32 - 1:
        raise ValueError("seed_must_be_nonnegative_32_bit_integer")
    circuit = _build_circuit(request.get("circuit"))
    result = bridge.execute(circuit, backend=backend, shots=shots, seed=seed)
    return {
        "schema_version": "heavenzfire.quantum-job-result.v1",
        "job_id": str(uuid.uuid4()),
        "submitted_at_ns": str(time.time_ns()),
        "result": result,
    }


def main() -> int:
    try:
        response = execute(_read_request())
        sys.stdout.write(json.dumps(response, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n")
        return 0
    except Exception as exc:
        sys.stdout.write(json.dumps({
            "schema_version": "heavenzfire.quantum-job-error.v1",
            "error": str(exc)[:500],
            "error_type": type(exc).__name__,
        }, sort_keys=True) + "\n")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
