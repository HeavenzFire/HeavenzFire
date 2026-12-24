"""Classical instruction-level emulator for the HeavenzFire quantum interface.

This backend fetches, decodes, and executes circuit instructions in a local
classical runtime. Its logical qubit register is represented by a statevector;
it does not create physical qubits or establish quantum advantage.
"""
from __future__ import annotations

import cmath
import math
import random

from .simulator import SimulatorBackend
from ..bridge.contracts import RESULT_SCHEMA
from .. import __version__


class ClassicalQuantumEmulator(SimulatorBackend):
    """Execute quantum instructions through an explicit classical runtime."""

    name = "emulator"
    version = "hf-classical-qpu-emulator-0.2"

    def health(self) -> dict:
        return {
            "name": self.name,
            "status": "available",
            "version": self.version,
            "execution_mode": "emulation",
            "implementation": "classical_instruction_emulator",
            "physical_qubits": False,
            "max_qubits": 12,
        }

    def execute(self, compiled: dict, *, shots: int, seed: int) -> dict:
        if compiled.get("backend") != self.name:
            raise ValueError("compiled circuit targets a different backend")

        circuit = compiled["circuit"]
        n = circuit["num_qubits"]
        # Logical register: |0...0>, represented on ordinary classical memory.
        state = [0j] * (1 << n)
        state[0] = 1 + 0j
        inv_sqrt2 = 1 / math.sqrt(2)
        trace = []

        # Fetch/decode/execute each instruction in program-counter order.
        for pc, instruction in enumerate(circuit["operations"]):
            gate = instruction["gate"]
            target = instruction["target"]
            trace_item = {"pc": pc, "opcode": gate, "target": target}

            if gate == "H":
                self._apply_single(state, target, ((inv_sqrt2, inv_sqrt2), (inv_sqrt2, -inv_sqrt2)))
            elif gate == "X":
                self._apply_single(state, target, ((0j, 1+0j), (1+0j, 0j)))
            elif gate == "Y":
                self._apply_single(state, target, ((0j, -1j), (1j, 0j)))
            elif gate == "Z":
                self._apply_single(state, target, ((1+0j, 0j), (0j, -1+0j)))
            elif gate in {"RX", "RY", "RZ"}:
                theta = instruction["angle"]
                c, s = math.cos(theta / 2), math.sin(theta / 2)
                trace_item["angle"] = theta
                if gate == "RX":
                    matrix = ((c, -1j*s), (-1j*s, c))
                elif gate == "RY":
                    matrix = ((c, -s), (s, c))
                else:
                    matrix = ((cmath.exp(-1j*theta/2), 0j), (0j, cmath.exp(1j*theta/2)))
                self._apply_single(state, target, matrix)
            elif gate == "CX":
                control = instruction["control"]
                trace_item["control"] = control
                control_bit, target_bit = 1 << control, 1 << target
                for index in range(len(state)):
                    if index & control_bit and not index & target_bit:
                        other = index | target_bit
                        state[index], state[other] = state[other], state[index]
            else:
                raise ValueError(f"unsupported emulated instruction: {gate}")

            trace.append(trace_item)

        probabilities = [abs(amplitude) ** 2 for amplitude in state]
        norm = sum(probabilities)
        if not math.isfinite(norm) or abs(norm - 1.0) > 1e-10:
            raise ArithmeticError(f"emulator state normalization failed: {norm}")

        rng = random.Random(seed)
        cumulative = []
        running = 0.0
        for probability in probabilities:
            running += probability
            cumulative.append(running)
        counts: dict[str, int] = {}
        for _ in range(shots):
            draw = rng.random()
            index = next((i for i, boundary in enumerate(cumulative) if draw < boundary), len(cumulative)-1)
            bitstring = format(index, f"0{n}b")
            counts[bitstring] = counts.get(bitstring, 0) + 1
        counts = dict(sorted(counts.items()))

        return {
            "schema": RESULT_SCHEMA,
            "backend": self.name,
            "backend_version": self.version,
            "software_version": __version__,
            "execution_mode": "emulation",
            "circuit_sha256": compiled["circuit_sha256"],
            "circuit": circuit,
            "shots": shots,
            "seed": seed,
            "counts": counts,
            "statevector_norm": norm,
            "statevector": [[round(a.real, 15), round(a.imag, 15)] for a in state],
            "ideal_probabilities": {
                format(i, f"0{n}b"): round(p, 15)
                for i, p in enumerate(probabilities) if p > 1e-15
            },
            "emulation": {
                "runtime": "heavenzfire.classical_quantum_emulator.v1",
                "instruction_count": len(trace),
                "logical_qubits": n,
                "physical_qubits": False,
                "state_engine": "classical_statevector",
                "instruction_trace": trace,
            },
        }
