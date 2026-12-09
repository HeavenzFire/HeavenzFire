"""Shared provider registry and execution facade for UnifiedField quantum backends."""
from __future__ import annotations

from typing import Any, Protocol

from .core import Circuit, SCHEMA, StatevectorEmulator, sha256_json


class QuantumProvider(Protocol):
    backend_id: str
    backend_version: str
    execution_kind: str
    hardware_execution: bool

    def run(self, circuit: Circuit, shots: int, seed: int) -> dict[str, Any]: ...


class BackendRegistry:
    """Explicit provider registry; unavailable providers fail closed."""

    def __init__(self, include_qiskit_aer: bool = True):
        self._backends: dict[str, QuantumProvider] = {
            "statevector-emulator": StatevectorEmulator()
        }
        self._unavailable: list[dict[str, Any]] = []
        if include_qiskit_aer:
            try:
                self.register("qiskit-aer", self._create_qiskit_aer())
            except Exception as exc:
                self._unavailable.append({
                    "name": "qiskit-aer",
                    "backend_id": None,
                    "execution_kind": "EMULATION",
                    "available": False,
                    "hardware": False,
                    "reason": f"Optional Qiskit Aer provider unavailable: {type(exc).__name__}: {exc}",
                })

    @staticmethod
    def _create_qiskit_aer() -> QuantumProvider:
        from .aer_provider import QiskitAerProvider
        return QiskitAerProvider()

    def register(self, name: str, provider: QuantumProvider) -> None:
        if not isinstance(name, str) or not name.strip():
            raise ValueError("provider name must be a non-empty string")
        if not callable(getattr(provider, "run", None)):
            raise TypeError("provider must implement run()")
        if not isinstance(getattr(provider, "backend_id", None), str):
            raise TypeError("provider must declare a string backend_id")
        if getattr(provider, "hardware_execution", None) is not False:
            raise ValueError("hardware providers require a separate hardware-specific registration policy")
        if getattr(provider, "execution_kind", None) != "EMULATION":
            raise ValueError("emulation providers must declare execution_kind='EMULATION'")
        if not isinstance(getattr(provider, "backend_version", None), str):
            raise TypeError("provider must declare a string backend_version")
        self._backends[name] = provider
        self._unavailable = [item for item in self._unavailable if item["name"] != name]

    def available(self) -> list[dict[str, Any]]:
        entries = []
        for name, provider in sorted(self._backends.items()):
            health = getattr(provider, "health", None)
            details = dict(health()) if callable(health) else {}
            details.setdefault("name", name)
            details.setdefault("backend_id", provider.backend_id)
            details.setdefault("backend_version", provider.backend_version)
            details.setdefault("execution_kind", provider.execution_kind)
            details.setdefault("available", True)
            details.setdefault("hardware", provider.hardware_execution)
            entries.append(details)
        entries.extend(self._unavailable)
        entries.append({
            "name": "quantum-hardware",
            "backend_id": None,
            "execution_kind": "HARDWARE",
            "available": False,
            "hardware": True,
            "reason": "No physical quantum provider is configured.",
        })
        return entries

    def get(self, name: str) -> QuantumProvider:
        try:
            return self._backends[name]
        except KeyError as exc:
            raise ValueError(f"backend is not configured: {name}") from exc


class QuantumBridge:
    """Stable execution facade shared by statevector and Qiskit Aer providers."""

    def __init__(self, registry: BackendRegistry | None = None):
        self.registry = registry or BackendRegistry()

    def health(self) -> dict[str, Any]:
        backends = self.registry.available()
        emulation_ready = any(item["available"] and not item["hardware"] for item in backends)
        return {
            "status": "ok" if emulation_ready else "unavailable",
            "backends": backends,
            "hardware_ready": any(item["available"] and item["hardware"] for item in backends),
            "emulation_ready": emulation_ready,
        }

    def execute(
        self,
        circuit: Circuit,
        backend: str = "statevector-emulator",
        shots: int = 10_000,
        seed: int = 144,
    ) -> dict[str, Any]:
        if not isinstance(circuit, Circuit):
            raise TypeError("circuit must be a quantum_bridge.Circuit")
        snapshot_data = circuit.to_dict()
        snapshot = Circuit(
            num_qubits=snapshot_data["num_qubits"],
            name=snapshot_data["name"],
            operations=[dict(op) for op in snapshot_data["operations"]],
        )
        provider = self.registry.get(backend)
        run = provider.run(snapshot, shots=shots, seed=seed)
        if not isinstance(run, dict):
            raise TypeError("provider run() must return a dictionary")
        envelope = {
            "schema": SCHEMA,
            "backend_name": backend,
            "backend_id": provider.backend_id,
            "backend_version": provider.backend_version,
            "execution_kind": "EMULATION",
            "hardware_execution": False,
            "circuit": snapshot_data,
        }
        collisions = set(envelope).intersection(run)
        conflicting = [key for key in collisions if run[key] != envelope[key]]
        if conflicting:
            raise ValueError(
                "provider output conflicts with reserved execution-envelope fields: "
                + ", ".join(sorted(conflicting))
            )
        payload = {**{key: value for key, value in run.items() if key not in envelope},
                   **envelope}
        payload["circuit_sha256"] = sha256_json(payload["circuit"])
        payload["artifact_sha256"] = sha256_json(payload)
        return payload
