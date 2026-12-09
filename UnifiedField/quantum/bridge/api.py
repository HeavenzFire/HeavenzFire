"""Real Qiskit Aer execution bridge. Simulator results are not hardware results."""
from __future__ import annotations

import hashlib
import json
import math
import time
from typing import Any

from qiskit import QuantumCircuit, transpile
from qiskit_aer import AerSimulator


class SovereignQuantumBridge:
    """Bounded, auditable circuit interface backed by Qiskit Aer."""

    GATES = {"h", "x", "y", "z", "s", "t", "rx", "ry", "rz", "cx", "cz"}

    def __init__(self, backend_type: str = "simulator", seed: int | None = 42):
        if backend_type != "simulator":
            raise ValueError("Only the local Aer simulator is enabled; hardware providers require explicit adapters.")
        if seed is not None and (isinstance(seed, bool) or not isinstance(seed, int) or seed < 0):
            raise ValueError("seed must be a non-negative integer or None.")
        self.backend_type = backend_type
        self.seed = seed
        self.backend = AerSimulator(max_parallel_threads=1, max_parallel_experiments=1, max_parallel_shots=1)
        self.orchestrator_node_id = "Orchestrator-33::QuantumEngine"
        self._compiled_circuits: dict[str, QuantumCircuit] = {}

    def health(self) -> dict[str, Any]:
        """Report actual provider availability; no synthetic frequency/coherence claims."""
        return {
            "status": "ready",
            "backend": self.backend.name,
            "backend_type": "local_simulator",
            "qiskit_backend_version": self.backend.configuration().backend_version,
            "frequency_hz": None,
            "physical_quantum_hardware": False,
            "timestamp_ns": str(time.time_ns()),
        }

    @classmethod
    def _build_circuit(cls, circuit_def: dict[str, Any]) -> QuantumCircuit:
        if not isinstance(circuit_def, dict):
            raise TypeError("circuit_def must be a dictionary.")
        qubits = circuit_def.get("qubits")
        operations = circuit_def.get("operations")
        if isinstance(qubits, bool) or not isinstance(qubits, int) or not 1 <= qubits <= 20:
            raise ValueError("qubits must be an integer from 1 to 20.")
        if not isinstance(operations, list) or len(operations) > 256:
            raise ValueError("operations must be a list containing at most 256 gates.")
        circuit = QuantumCircuit(qubits)
        for index, operation in enumerate(operations):
            if not isinstance(operation, dict):
                raise ValueError(f"operation {index} must be an object.")
            gate = operation.get("gate")
            targets = operation.get("qubits")
            if gate not in cls.GATES or not isinstance(targets, list):
                raise ValueError(f"operation {index} has an unsupported gate or invalid qubit list.")
            expected_arity = 2 if gate in {"cx", "cz"} else 1
            if len(targets) != expected_arity or any(
                isinstance(q, bool) or not isinstance(q, int) or q < 0 or q >= qubits for q in targets
            ):
                raise ValueError(f"operation {index} has invalid qubit indices or arity.")
            if len(set(targets)) != len(targets):
                raise ValueError(f"operation {index} cannot target the same qubit twice.")
            if gate in {"rx", "ry", "rz"}:
                angle = operation.get("angle")
                if isinstance(angle, bool) or not isinstance(angle, (int, float)) or not math.isfinite(angle):
                    raise ValueError(f"operation {index} requires a finite numeric angle.")
                getattr(circuit, gate)(float(angle), targets[0])
            elif gate == "cx":
                circuit.cx(targets[0], targets[1])
            elif gate == "cz":
                circuit.cz(targets[0], targets[1])
            else:
                getattr(circuit, gate)(targets[0])
        circuit.measure_all()
        return circuit

    def compile(self, circuit_def: dict[str, Any]) -> dict[str, Any]:
        """Validate and transpile a declarative circuit; return JSON-safe metadata only."""
        circuit = self._build_circuit(circuit_def)
        canonical = json.dumps(circuit_def, sort_keys=True, separators=(",", ":"), allow_nan=False)
        circuit_id = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
        compiled = transpile(circuit, self.backend, seed_transpiler=self.seed)
        self._compiled_circuits[circuit_id] = compiled
        return {
            "circuit_id": circuit_id,
            "circuit_def": json.loads(canonical),
            "qubits": circuit.num_qubits,
            "backend": self.backend.name,
            "backend_type": "local_simulator",
            "transpiled_depth": compiled.depth(),
            "compiled_at_ns": str(time.time_ns()),
        }

    def execute(self, compiled_circuit: dict[str, Any], shots: int = 2048) -> dict[str, Any]:
        if isinstance(shots, bool) or not isinstance(shots, int) or not 1 <= shots <= 1_000_000:
            raise ValueError("shots must be an integer from 1 to 1,000,000.")
        if not isinstance(compiled_circuit, dict):
            raise ValueError("compiled_circuit must be metadata returned by this bridge's compile method.")
        circuit_id = compiled_circuit.get("circuit_id")
        circuit = self._compiled_circuits.get(circuit_id)
        if circuit is None:
            raise ValueError("Unknown circuit_id; compile the circuit on this bridge instance before execution.")
        started = time.perf_counter_ns()
        run_options = {"shots": shots}
        if self.seed is not None:
            run_options["seed_simulator"] = self.seed
        result = self.backend.run(circuit, **run_options).result()
        counts = {key.replace(" ", ""): int(value) for key, value in result.get_counts().items()}
        return {
            "circuit_id": circuit_id,
            "shots": shots,
            "counts": counts,
            "seed": self.seed,
            "backend": self.backend.name,
            "backend_type": "local_simulator",
            "physical_quantum_hardware": False,
            "execution_time_ns": time.perf_counter_ns() - started,
            "executed_at_ns": str(time.time_ns()),
        }

    @staticmethod
    def measure(execution_payload: dict[str, Any]) -> dict[str, int]:
        return dict(execution_payload.get("counts", {}))

    @staticmethod
    def analyze(counts: dict[str, int]) -> dict[str, Any]:
        if not isinstance(counts, dict) or not counts:
            raise ValueError("counts must be a non-empty dictionary.")
        total = sum(counts.values())
        if total <= 0 or any(isinstance(v, bool) or not isinstance(v, int) or v < 0 for v in counts.values()):
            raise ValueError("counts must contain non-negative integer frequencies with a positive total.")
        probabilities = {key: value / total for key, value in counts.items() if value}
        shannon_entropy_bits = -sum(p * math.log2(p) for p in probabilities.values())
        return {
            "total_shots": total,
            "probabilities": probabilities,
            "shannon_entropy_bits": shannon_entropy_bits,
        }

    @staticmethod
    def verify(analysis_result: dict[str, Any], expected_shots: int) -> bool:
        try:
            probabilities = analysis_result["probabilities"]
            total = analysis_result["total_shots"]
            return (
                total == expected_shots
                and bool(probabilities)
                and all(math.isfinite(p) and 0.0 <= p <= 1.0 for p in probabilities.values())
                and abs(sum(probabilities.values()) - 1.0) < 1e-12
            )
        except (KeyError, TypeError, ValueError):
            return False

    @staticmethod
    def attest(experiment_record: dict[str, Any]) -> str:
        """Attach a SHA-256 digest over the record before its digest field."""
        payload = {k: v for k, v in experiment_record.items() if k != "provenance_hash"}
        serialized = json.dumps(payload, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")
        digest = hashlib.sha256(serialized).hexdigest()
        experiment_record["provenance_hash"] = digest
        return digest
