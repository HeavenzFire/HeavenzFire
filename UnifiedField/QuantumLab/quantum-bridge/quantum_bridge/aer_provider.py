"""Optional Qiskit Aer adapter for the shared QuantumBridge provider contract."""
from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import Any

from .core import Circuit


def _load_aer_bridge_class():
    """Load the existing UnifiedField Aer implementation without sys.path mutation."""
    unified_field_root = Path(__file__).resolve().parents[3]
    api_path = unified_field_root / "quantum" / "bridge" / "api.py"
    if not api_path.is_file():
        raise ImportError(f"UnifiedField Qiskit bridge was not found at {api_path}")
    spec = importlib.util.spec_from_file_location(
        "heavenzfire_unifiedfield_qiskit_bridge_api", api_path
    )
    if spec is None or spec.loader is None:
        raise ImportError(f"Could not load Qiskit bridge module at {api_path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.SovereignQuantumBridge


class QiskitAerProvider:
    """Adapter that presents the existing Qiskit Aer engine as a shared provider."""

    backend_id = "qiskit-aer:aer_simulator"
    execution_kind = "SIMULATION"
    hardware_execution = False

    def __init__(self):
        bridge_class = _load_aer_bridge_class()
        self._bridge_class = bridge_class
        self._health = bridge_class(seed=144).health()
        self.backend_version = self._health["qiskit_backend_version"]

    def health(self) -> dict[str, Any]:
        return {
            "name": "qiskit-aer",
            "backend_id": self.backend_id,
            "backend_version": self.backend_version,
            "execution_kind": self.execution_kind,
            "available": True,
            "hardware": False,
            "physical_quantum_hardware": False,
            "backend": self._health["backend"],
        }

    @staticmethod
    def _to_declarative(circuit: Circuit) -> dict[str, Any]:
        operations = []
        for op in circuit.operations:
            gate = op["gate"].lower()
            if gate in {"cx", "cz"}:
                targets = [op["control"], op["target"]]
            else:
                targets = [op["target"]]
            item = {"gate": gate, "qubits": targets}
            if gate in {"rx", "ry", "rz"}:
                item["angle"] = op["angle"]
            operations.append(item)
        return {"qubits": circuit.num_qubits, "operations": operations}

    def run(self, circuit: Circuit, shots: int = 10_000, seed: int = 144) -> dict[str, Any]:
        if not isinstance(circuit, Circuit):
            raise TypeError("circuit must be a quantum_bridge.Circuit")
        if isinstance(seed, bool) or not isinstance(seed, int) or seed < 0:
            raise ValueError("seed must be a non-negative integer")
        bridge = self._bridge_class(seed=seed)
        compiled = bridge.compile(self._to_declarative(circuit))
        result = bridge.execute(compiled, shots=shots)
        total = sum(result["counts"].values())
        probabilities = {
            key: count / total for key, count in sorted(result["counts"].items()) if count
        }
        return {
            "backend_id": self.backend_id,
            "backend_version": self.backend_version,
            "execution_kind": self.execution_kind,
            "hardware_execution": False,
            "shots": result["shots"],
            "seed": seed,
            "counts": result["counts"],
            "probabilities": probabilities,
            "statevector": None,
            "statevector_available": False,
            "state_norm": None,
            "circuit_id": result["circuit_id"],
            "transpiled_depth": compiled["transpiled_depth"],
            "execution_time_ns": result["execution_time_ns"],
        }
