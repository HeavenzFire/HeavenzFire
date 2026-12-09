"""Bounded SPSA optimization with deterministic adaptive shot allocation."""
from __future__ import annotations

import math
import random
from collections.abc import Callable, Sequence
from typing import Any

from .core import MAX_SHOTS

Objective = Callable[[Sequence[float], int, int], float]


class SPSAOptimizer:
    """Minimize a scalar objective using two objective evaluations per step.

    The objective receives (parameters, shots, evaluation_seed). Shot allocation
    doubles when the paired perturbation signal is small and halves when it is
    comfortably above the configured threshold. This is a compute-budget
    heuristic, not a calibrated quantum measurement-noise estimator.
    """

    def __init__(
        self,
        *,
        learning_rate: float = 0.08,
        perturbation: float = 0.1,
        stability_offset: float = 10.0,
        alpha: float = 0.602,
        gamma: float = 0.101,
        min_shots: int = 32,
        max_shots: int = 4096,
        initial_shots: int = 128,
        signal_threshold: float = 1e-3,
    ) -> None:
        numeric = (learning_rate, perturbation, stability_offset, alpha, gamma, signal_threshold)
        if any(isinstance(x, bool) or not isinstance(x, (int, float)) or not math.isfinite(x) for x in numeric):
            raise ValueError("SPSA numeric settings must be finite numbers")
        if learning_rate <= 0 or perturbation <= 0 or stability_offset < 0:
            raise ValueError("learning_rate and perturbation must be positive; stability_offset nonnegative")
        if not 0.0 < alpha <= 1.0 or not 0.0 < gamma <= 1.0 or signal_threshold < 0:
            raise ValueError("alpha/gamma must be in (0, 1] and signal_threshold nonnegative")
        for name, value in (("min_shots", min_shots), ("max_shots", max_shots), ("initial_shots", initial_shots)):
            if isinstance(value, bool) or not isinstance(value, int) or value < 1:
                raise ValueError(f"{name} must be a positive integer")
        if not min_shots <= initial_shots <= max_shots <= MAX_SHOTS:
            raise ValueError(f"shot settings must satisfy min_shots <= initial_shots <= max_shots <= {MAX_SHOTS}")
        self.learning_rate = float(learning_rate)
        self.perturbation = float(perturbation)
        self.stability_offset = float(stability_offset)
        self.alpha = float(alpha)
        self.gamma = float(gamma)
        self.min_shots = min_shots
        self.max_shots = max_shots
        self.initial_shots = initial_shots
        self.signal_threshold = float(signal_threshold)

    def minimize(
        self,
        objective: Objective,
        initial_parameters: Sequence[float],
        *,
        iterations: int = 100,
        seed: int = 144,
    ) -> dict[str, Any]:
        if not callable(objective):
            raise TypeError("objective must be callable")
        if isinstance(iterations, bool) or not isinstance(iterations, int) or not 1 <= iterations <= 10_000:
            raise ValueError("iterations must be an integer from 1 to 10000")
        if isinstance(seed, bool) or not isinstance(seed, int):
            raise TypeError("seed must be an integer")
        parameters = [float(value) for value in initial_parameters]
        if not parameters or not all(math.isfinite(value) for value in parameters):
            raise ValueError("initial_parameters must be a non-empty finite sequence")

        rng = random.Random(seed)
        shots = self.initial_shots
        shot_history: list[int] = []
        signal_history: list[float] = []
        total_shots = 0

        def evaluate(values: list[float], budget: int) -> float:
            nonlocal total_shots
            evaluation_seed = rng.randrange(0, 2**31)
            result = objective(tuple(values), budget, evaluation_seed)
            if isinstance(result, bool) or not isinstance(result, (int, float)) or not math.isfinite(result):
                raise ValueError("objective must return a finite numeric loss")
            total_shots += budget
            return float(result)

        for step in range(iterations):
            ck = self.perturbation / ((step + 1) ** self.gamma)
            ak = self.learning_rate / ((step + 1 + self.stability_offset) ** self.alpha)
            delta = [1.0 if rng.getrandbits(1) else -1.0 for _ in parameters]
            plus = [value + ck * direction for value, direction in zip(parameters, delta)]
            minus = [value - ck * direction for value, direction in zip(parameters, delta)]
            y_plus = evaluate(plus, shots)
            y_minus = evaluate(minus, shots)
            signal = abs(y_plus - y_minus)
            gradient_scale = (y_plus - y_minus) / (2.0 * ck)
            parameters = [
                value - ak * gradient_scale * direction
                for value, direction in zip(parameters, delta)
            ]
            if not all(math.isfinite(value) for value in parameters):
                raise ArithmeticError("SPSA produced non-finite parameters")
            shot_history.append(shots)
            signal_history.append(signal)
            if signal < self.signal_threshold and shots < self.max_shots:
                shots = min(self.max_shots, shots * 2)
            elif signal > 4.0 * self.signal_threshold and shots > self.min_shots:
                shots = max(self.min_shots, shots // 2)

        return {
            "optimizer": "SPSA",
            "seed": seed,
            "parameters": parameters,
            "iterations": iterations,
            "circuit_evaluations": 2 * iterations,
            "total_shots": total_shots,
            "shots_per_iteration": shot_history,
            "paired_signal": signal_history,
            "gradient_evaluations_per_iteration": 2,
            "execution_kind": "EMULATION",
            "hardware_execution": False,
        }
