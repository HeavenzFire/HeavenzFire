"""Small, deterministic pure-Python statevector simulator for test circuits."""
from __future__ import annotations

import cmath
import hashlib
import json
import math
import random

from .. import __version__
from ..bridge.contracts import COMPILED_SCHEMA, RESULT_SCHEMA


class SimulatorBackend:
    name = "simulator"
    version = "hf-statevector-0.1"

    def health(self) -> dict:
        return {"name": self.name, "status": "available", "version": self.version,
                "execution_mode": "simulation", "max_qubits": 12}

    def compile(self, circuit: dict) -> dict:
        canonical = json.dumps(circuit, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        return {"schema": COMPILED_SCHEMA, "backend": self.name, "backend_version": self.version,
                "software_version": __version__, "circuit_sha256": hashlib.sha256(canonical.encode()).hexdigest(),
                "circuit": circuit}

    @staticmethod
    def _apply_single(state: list[complex], target: int, matrix: tuple[tuple[complex, complex], tuple[complex, complex]]) -> None:
        bit = 1 << target
        for base in range(0, len(state), bit * 2):
            for offset in range(bit):
                i0, i1 = base + offset, base + offset + bit
                a, b = state[i0], state[i1]
                state[i0] = matrix[0][0] * a + matrix[0][1] * b
                state[i1] = matrix[1][0] * a + matrix[1][1] * b

    def _statevector(self, circuit: dict) -> list[complex]:
        n = circuit["num_qubits"]
        state = [0j] * (1 << n)
        state[0] = 1 + 0j
        inv_sqrt2 = 1 / math.sqrt(2)
        for op in circuit["operations"]:
            gate, target = op["gate"], op["target"]
            if gate == "H":
                self._apply_single(state, target, ((inv_sqrt2, inv_sqrt2), (inv_sqrt2, -inv_sqrt2)))
            elif gate == "X":
                self._apply_single(state, target, ((0j, 1+0j), (1+0j, 0j)))
            elif gate == "Y":
                self._apply_single(state, target, ((0j, -1j), (1j, 0j)))
            elif gate == "Z":
                self._apply_single(state, target, ((1+0j, 0j), (0j, -1+0j)))
            elif gate in {"RX", "RY", "RZ"}:
                theta = op["angle"]
                c, s = math.cos(theta / 2), math.sin(theta / 2)
                if gate == "RX":
                    matrix = ((c, -1j*s), (-1j*s, c))
                elif gate == "RY":
                    matrix = ((c, -s), (s, c))
                else:
                    matrix = ((cmath.exp(-1j*theta/2), 0j), (0j, cmath.exp(1j*theta/2)))
                self._apply_single(state, target, matrix)
            elif gate == "CX":
                control_bit, target_bit = 1 << op["control"], 1 << target
                for index in range(len(state)):
                    if index & control_bit and not index & target_bit:
                        other = index | target_bit
                        state[index], state[other] = state[other], state[index]
            else:
                raise ValueError(f"unsupported gate: {gate}")
        return state

    def execute(self, compiled: dict, *, shots: int, seed: int) -> dict:
        if compiled.get("backend") != self.name:
            raise ValueError("compiled circuit targets a different backend")
        circuit = compiled["circuit"]
        state = self._statevector(circuit)
        probabilities = [abs(amplitude) ** 2 for amplitude in state]
        norm = sum(probabilities)
        if not math.isfinite(norm) or abs(norm - 1.0) > 1e-10:
            raise ArithmeticError(f"statevector normalization failed: {norm}")
        rng = random.Random(seed)
        cumulative = []
        running = 0.0
        for probability in probabilities:
            running += probability
            cumulative.append(running)
        counts: dict[str, int] = {}
        n = circuit["num_qubits"]
        for _ in range(shots):
            draw = rng.random()
            index = next((i for i, boundary in enumerate(cumulative) if draw < boundary), len(cumulative)-1)
            bitstring = format(index, f"0{n}b")
            counts[bitstring] = counts.get(bitstring, 0) + 1
        counts = dict(sorted(counts.items()))
        return {"schema": RESULT_SCHEMA, "backend": self.name, "backend_version": self.version,
                "software_version": __version__, "execution_mode": "simulation",
                "circuit_sha256": compiled["circuit_sha256"], "circuit": circuit,
                "shots": shots, "seed": seed, "counts": counts,
                "statevector_norm": norm,
                "statevector": [[round(a.real, 15), round(a.imag, 15)] for a in state],
                "ideal_probabilities": {format(i, f"0{n}b"): round(p, 15)
                                        for i, p in enumerate(probabilities) if p > 1e-15}}
