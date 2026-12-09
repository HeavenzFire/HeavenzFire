"""Explicit registry for classical emulation, reference simulation, and hardware."""
from __future__ import annotations

from typing import Dict

from ..backends.emulator import ClassicalQuantumEmulator
from ..backends.hardware import HardwareBackend
from ..backends.simulator import SimulatorBackend


class BackendNotFoundError(LookupError):
    pass


class BackendRegistry:
    def __init__(self) -> None:
        self._backends: Dict[str, object] = {}
        self.register(SimulatorBackend())
        self.register(ClassicalQuantumEmulator())
        self.register(HardwareBackend())

    def register(self, backend: object) -> None:
        name = getattr(backend, "name", None)
        if not isinstance(name, str) or not name:
            raise TypeError("backend must expose a non-empty name")
        if name in self._backends:
            raise ValueError(f"backend already registered: {name}")
        self._backends[name] = backend

    def get(self, name: str):
        try:
            return self._backends[name]
        except KeyError as exc:
            raise BackendNotFoundError(f"unknown backend: {name}") from exc

    def health(self) -> dict:
        return {name: backend.health() for name, backend in sorted(self._backends.items())}

    def names(self) -> tuple[str, ...]:
        return tuple(sorted(self._backends))


registry = BackendRegistry()
