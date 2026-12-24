"""Stable Python API for independent quantum bridge operations."""
from __future__ import annotations

from copy import deepcopy
import hashlib
import hmac
import json
import math
from typing import Any, Iterable

from .. import __version__
from .backend_registry import registry
from .contracts import CIRCUIT_SCHEMA, COMPILED_SCHEMA, RESULT_SCHEMA


def _canonical_bytes(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                      allow_nan=False).encode("utf-8")


def health(backend: str | None = None) -> dict:
    states = registry.health()
    if backend is not None:
        if backend not in states:
            return {"ok": False, "backend": backend, "error": "unknown backend"}
        state = states[backend]
        return {"ok": state.get("status") == "available", "backend": state}
    return {"ok": states.get("simulator", {}).get("status") == "available",
            "service": "heavenzfire-quantum-bridge", "api_version": "1.0",
            "software_version": __version__, "backends": states}


def validate_circuit(circuit: dict) -> dict:
    if not isinstance(circuit, dict) or circuit.get("schema") != CIRCUIT_SCHEMA:
        raise ValueError(f"circuit schema must be {CIRCUIT_SCHEMA}")
    n = circuit.get("num_qubits")
    if not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= 12:
        raise ValueError("num_qubits must be an integer from 1 to 12 (simulator memory bound)")
    operations = circuit.get("operations")
    if not isinstance(operations, list) or len(operations) > 256:
        raise ValueError("operations must be a list containing at most 256 gates")
    allowed = {"H", "X", "Y", "Z", "RX", "RY", "RZ", "CX"}
    normalized = []
    for index, operation in enumerate(operations):
        if not isinstance(operation, dict):
            raise ValueError(f"operation {index} must be an object")
        gate = operation.get("gate")
        if gate not in allowed:
            raise ValueError(f"operation {index} has unsupported gate: {gate}")
        target = operation.get("target")
        if not isinstance(target, int) or isinstance(target, bool) or not 0 <= target < n:
            raise ValueError(f"operation {index} target is outside circuit")
        item = {"gate": gate, "target": target}
        if gate == "CX":
            control = operation.get("control")
            if not isinstance(control, int) or isinstance(control, bool) or not 0 <= control < n or control == target:
                raise ValueError(f"operation {index} requires a distinct valid control")
            item["control"] = control
        if gate in {"RX", "RY", "RZ"}:
            angle = operation.get("angle")
            if not isinstance(angle, (int, float)) or isinstance(angle, bool) or not math.isfinite(angle):
                raise ValueError(f"operation {index} requires a finite angle")
            item["angle"] = float(angle)
        normalized.append(item)
    result = {"schema": CIRCUIT_SCHEMA, "name": str(circuit.get("name", "unnamed"))[:128],
              "num_qubits": n, "operations": normalized}
    if "metadata" in circuit:
        if not isinstance(circuit["metadata"], dict):
            raise ValueError("metadata must be an object")
        result["metadata"] = deepcopy(circuit["metadata"])
    return result


def compile(circuit: dict, backend: str = "simulator") -> dict:
    spec = validate_circuit(circuit)
    engine = registry.get(backend)
    return engine.compile(spec)


def execute(compiled: dict, *, shots: int = 1024, seed: int = 369) -> dict:
    if not isinstance(shots, int) or isinstance(shots, bool) or not 1 <= shots <= 1_000_000:
        raise ValueError("shots must be an integer from 1 to 1,000,000")
    if not isinstance(seed, int) or isinstance(seed, bool) or not 0 <= seed <= 2**32 - 1:
        raise ValueError("seed must be an integer from 0 to 2^32-1")
    if not isinstance(compiled, dict) or compiled.get("schema") != COMPILED_SCHEMA:
        raise ValueError(f"compiled circuit schema must be {COMPILED_SCHEMA}")
    # A caller can mutate a previously compiled payload, so revalidate its embedded
    # circuit at the execution boundary before a backend allocates simulator memory.
    circuit = validate_circuit(compiled.get("circuit"))
    canonical = json.dumps(circuit, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                           allow_nan=False).encode("utf-8")
    digest = hashlib.sha256(canonical).hexdigest()
    if not isinstance(compiled.get("circuit_sha256"), str) or not hmac.compare_digest(
        digest, compiled["circuit_sha256"]
    ):
        raise ValueError("compiled circuit digest mismatch")
    backend = registry.get(compiled.get("backend"))
    safe_compiled = deepcopy(compiled)
    safe_compiled["circuit"] = circuit
    result = backend.execute(safe_compiled, shots=shots, seed=seed)
    # Results own an immutable-in-practice snapshot, not the caller's compiled dict.
    result["circuit"] = deepcopy(circuit)
    return result


def measure(result: dict) -> dict:
    _validate_result_shape(result)
    return dict(result["counts"])


def analyze(result: dict) -> dict:
    _validate_result_shape(result)
    shots = result["shots"]
    probabilities = {state: count / shots for state, count in sorted(result["counts"].items())}
    entropy = -sum(p * math.log2(p) for p in probabilities.values() if p > 0)
    return {"shots": shots, "probabilities": probabilities,
            "shannon_entropy_bits": entropy,
            "distinct_outcomes": len(probabilities),
            "backend": result["backend"], "execution_mode": result["execution_mode"]}


def _validate_result_shape(result: dict) -> None:
    if not isinstance(result, dict) or result.get("schema") != RESULT_SCHEMA:
        raise ValueError(f"result schema must be {RESULT_SCHEMA}")
    counts = result.get("counts")
    shots = result.get("shots")
    if not isinstance(counts, dict) or not counts or any(
        not isinstance(k, str) or not isinstance(v, int) or isinstance(v, bool) or v < 0
        for k, v in counts.items()
    ):
        raise ValueError("result counts are invalid")
    if not isinstance(shots, int) or isinstance(shots, bool) or shots <= 0:
        raise ValueError("result shots must be a positive integer")
    if sum(counts.values()) != shots:
        raise ValueError("measurement counts do not sum to shots")
    circuit = validate_circuit(result.get("circuit"))
    canonical = json.dumps(circuit, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                           allow_nan=False).encode("utf-8")
    digest = hashlib.sha256(canonical).hexdigest()
    if not isinstance(result.get("circuit_sha256"), str) or not hmac.compare_digest(
        digest, result["circuit_sha256"]
    ):
        raise ValueError("result circuit digest mismatch")


def verify(result: dict, *, tolerance: float = 1e-10) -> dict:
    failures = []
    checks = []
    try:
        _validate_result_shape(result)
        checks.append({"name": "measurement_count_total", "passed": True})
    except Exception as exc:
        failures.append(str(exc))
        checks.append({"name": "measurement_count_total", "passed": False})
        return {"valid": False, "checks": checks, "failures": failures}
    norm = result.get("statevector_norm")
    norm_ok = isinstance(norm, (int, float)) and math.isfinite(norm) and abs(norm - 1.0) <= tolerance
    checks.append({"name": "state_normalization", "passed": norm_ok, "value": norm})
    if not norm_ok:
        failures.append("statevector normalization invariant failed")
    backend = result.get("backend")
    mode = result.get("execution_mode")
    backend_ok = (
        (backend == "simulator" and mode == "simulation")
        or (backend == "emulator" and mode == "emulation")
        or (backend == "hardware" and mode == "hardware")
    )
    checks.append({"name": "backend_execution_identity", "passed": backend_ok,
                   "backend": backend, "execution_mode": mode})
    if not backend_ok:
        failures.append("backend identity and execution mode do not agree")
    if backend == "emulator":
        emulation = result.get("emulation")
        emulation_ok = (
            isinstance(emulation, dict)
            and emulation.get("runtime") == "heavenzfire.classical_quantum_emulator.v1"
            and emulation.get("physical_qubits") is False
            and emulation.get("state_engine") == "classical_statevector"
        )
        checks.append({"name": "emulator_execution_attestation", "passed": emulation_ok})
        if not emulation_ok:
            failures.append("emulator execution metadata is missing or inconsistent")
    return {"valid": not failures, "checks": checks, "failures": failures}


def attest(record: dict, artifacts: Iterable[str] = ()) -> dict:
    """Hash a JSON-compatible record and optional local artifact files."""
    from pathlib import Path

    if not isinstance(record, dict):
        raise TypeError("record must be an object")
    record_bytes = _canonical_bytes(record)
    artifact_hashes = []
    for item in artifacts:
        path = Path(item)
        if not path.is_file():
            raise FileNotFoundError(str(path))
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        artifact_hashes.append({"path": str(path), "sha256": digest})
    payload = {"schema": "heavenzfire.quantum.attestation.v1", "algorithm": "sha256",
               "record_sha256": hashlib.sha256(record_bytes).hexdigest(),
               "artifacts": artifact_hashes}
    payload["attestation_sha256"] = hashlib.sha256(_canonical_bytes(payload)).hexdigest()
    return payload
