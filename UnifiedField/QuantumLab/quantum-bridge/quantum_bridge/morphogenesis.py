"""Bounded dynamic circuit growth, pruning, and SPSA parameter refinement."""
from __future__ import annotations

import math
import random
from collections.abc import Callable, Sequence
from typing import Any

from .core import Circuit, MAX_OPERATIONS, MAX_SHOTS
from .optimization import SPSAOptimizer

CircuitObjective = Callable[[Circuit, int, int], float]


def _copy_circuit(circuit: Circuit) -> Circuit:
    data = circuit.to_dict()
    return Circuit(data["num_qubits"], data["name"], [dict(op) for op in data["operations"]])


class DynamicCircuitMorphogenesis:
    """Search circuit structures under explicit gate/evaluation/shot budgets.

    Lower objective values are better. Complexity is penalized by
    complexity_penalty * operation_count. Candidate generation is seeded and
    every circuit is validated by the shared Circuit contract.
    """

    def __init__(
        self,
        *,
        max_operations: int = 128,
        max_evaluations: int = 101,
        complexity_penalty: float = 1e-4,
    ) -> None:
        if isinstance(max_operations, bool) or not isinstance(max_operations, int) or not 0 <= max_operations <= MAX_OPERATIONS:
            raise ValueError(f"max_operations must be between 0 and {MAX_OPERATIONS}")
        if isinstance(max_evaluations, bool) or not isinstance(max_evaluations, int) or max_evaluations < 1:
            raise ValueError("max_evaluations must be a positive integer")
        if isinstance(complexity_penalty, bool) or not isinstance(complexity_penalty, (int, float)) or not math.isfinite(complexity_penalty) or complexity_penalty < 0:
            raise ValueError("complexity_penalty must be finite and nonnegative")
        self.max_operations = max_operations
        self.max_evaluations = max_evaluations
        self.complexity_penalty = float(complexity_penalty)

    def _grow(self, circuit: Circuit, rng: random.Random) -> Circuit:
        candidate = _copy_circuit(circuit)
        if len(candidate.operations) >= self.max_operations:
            return candidate
        target = rng.randrange(candidate.num_qubits)
        if candidate.num_qubits > 1 and rng.random() < 0.35:
            control = rng.randrange(candidate.num_qubits - 1)
            other = rng.randrange(candidate.num_qubits - 1)
            if other >= control:
                other += 1
            gate = rng.choice(("cx", "cz"))
            getattr(candidate, gate)(control, other)
        else:
            gate = rng.choice(("rx", "ry", "rz"))
            getattr(candidate, gate)(target, rng.uniform(-math.pi, math.pi))
        return candidate

    @staticmethod
    def _prune(circuit: Circuit, rng: random.Random) -> Circuit:
        candidate = _copy_circuit(circuit)
        if candidate.operations:
            del candidate.operations[rng.randrange(len(candidate.operations))]
        return candidate

    def search(
        self,
        initial_circuit: Circuit,
        objective: CircuitObjective,
        *,
        generations: int = 25,
        shots: int = 128,
        seed: int = 144,
    ) -> dict[str, Any]:
        if not isinstance(initial_circuit, Circuit):
            raise TypeError("initial_circuit must be a Circuit")
        initial_circuit.validate()
        if len(initial_circuit.operations) > self.max_operations:
            raise ValueError("initial circuit exceeds the configured operation budget")
        if not callable(objective):
            raise TypeError("objective must be callable")
        for name, value in (("generations", generations), ("shots", shots), ("seed", seed)):
            if isinstance(value, bool) or not isinstance(value, int):
                raise TypeError(f"{name} must be an integer")
        if generations < 0 or shots < 1 or shots > MAX_SHOTS:
            raise ValueError(f"generations must be nonnegative and shots must be from 1 to {MAX_SHOTS}")

        rng = random.Random(seed)
        current = _copy_circuit(initial_circuit)
        evaluations = 0
        history: list[dict[str, Any]] = []

        def score(candidate: Circuit) -> float:
            nonlocal evaluations
            if evaluations >= self.max_evaluations:
                raise RuntimeError("morphogenesis evaluation budget exhausted")
            candidate.validate()
            value = objective(_copy_circuit(candidate), shots, rng.randrange(0, 2**31))
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
                raise ValueError("objective must return a finite numeric loss")
            evaluations += 1
            return float(value) + self.complexity_penalty * len(candidate.operations)

        current_score = score(current)
        for generation in range(generations):
            if evaluations + 2 > self.max_evaluations:
                break
            grown = self._grow(current, rng)
            pruned = self._prune(current, rng)
            options = [(current, current_score, "retain")]
            for candidate, action in ((grown, "grow"), (pruned, "prune")):
                value = score(candidate)
                options.append((candidate, value, action))
            options.sort(key=lambda item: (item[1], len(item[0].operations), item[2]))
            selected, current_score, action = options[0]
            current = _copy_circuit(selected)
            history.append({
                "generation": generation,
                "selected_action": action,
                "objective": current_score,
                "operation_count": len(current.operations),
            })

        return {
            "circuit": current.to_dict(),
            "objective": current_score,
            "generations_completed": len(history),
            "circuit_evaluations": evaluations,
            "max_evaluations": self.max_evaluations,
            "max_operations": self.max_operations,
            "history": history,
            "seed": seed,
            "execution_kind": "EMULATION",
            "hardware_execution": False,
        }

    def optimize_parameters(
        self,
        circuit: Circuit,
        objective: CircuitObjective,
        *,
        optimizer: SPSAOptimizer | None = None,
        iterations: int = 50,
        shots: int = 128,
        seed: int = 144,
    ) -> dict[str, Any]:
        if not isinstance(circuit, Circuit):
            raise TypeError("circuit must be a Circuit")
        circuit.validate()
        if not callable(objective):
            raise TypeError("objective must be callable")
        if isinstance(shots, bool) or not isinstance(shots, int) or not 1 <= shots <= MAX_SHOTS:
            raise ValueError(f"shots must be an integer from 1 to {MAX_SHOTS}")
        base = _copy_circuit(circuit)
        locations = [
            (index, op["angle"])
            for index, op in enumerate(base.operations)
            if op["gate"] in {"RX", "RY", "RZ"}
        ]
        if not locations:
            return {
                "circuit": base.to_dict(),
                "optimizer": "SPSA",
                "parameter_count": 0,
                "circuit_evaluations": 0,
                "execution_kind": "EMULATION",
                "hardware_execution": False,
            }

        engine = optimizer or SPSAOptimizer(
            initial_shots=shots,
            min_shots=min(32, shots),
            max_shots=max(4096, shots),
        )
        initial = [angle for _, angle in locations]

        def parameter_objective(parameters: Sequence[float], budget: int, evaluation_seed: int) -> float:
            candidate = _copy_circuit(base)
            for (index, _), angle in zip(locations, parameters):
                candidate.operations[index]["angle"] = float(angle)
            candidate.validate()
            return objective(candidate, budget, evaluation_seed)

        result = engine.minimize(parameter_objective, initial, iterations=iterations, seed=seed)
        optimized = _copy_circuit(base)
        for (index, _), angle in zip(locations, result["parameters"]):
            optimized.operations[index]["angle"] = float(angle)
        result["circuit"] = optimized.to_dict()
        result["parameter_count"] = len(locations)
        result["shot_budget"] = {"min": engine.min_shots, "max": engine.max_shots}
        return result
