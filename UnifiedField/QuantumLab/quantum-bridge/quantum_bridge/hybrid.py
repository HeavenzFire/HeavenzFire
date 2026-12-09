"""Trainable hybrid quantum-circuit / classical-neural classifier.

The circuit feature map is evaluated by the project's statevector emulation
engine. A classical logistic head consumes per-qubit Z expectations. Trainable
RY angles use the parameter-shift rule; no autodiff framework is required.
"""
from __future__ import annotations

import math
import random
from collections.abc import Sequence

from .core import Circuit, simulate_statevector


def _sigmoid(value: float) -> float:
    if value >= 0:
        z = math.exp(-min(value, 700.0))
        return 1.0 / (1.0 + z)
    z = math.exp(max(value, -700.0))
    return z / (1.0 + z)


def _expectation_z(state: list[complex], qubits: int) -> list[float]:
    values = [0.0] * qubits
    for basis, amplitude in enumerate(state):
        probability = abs(amplitude) ** 2
        for q in range(qubits):
            values[q] += probability * (1.0 if ((basis >> q) & 1) == 0 else -1.0)
    return values


class HybridQuantumClassifier:
    """Variational RY/CX circuit features followed by a trainable logistic head.

    Inputs are rotation angles (radians), one per qubit. The circuit encodes
    each input with RY, applies trainable RY layers and a nearest-neighbor CX
    entangler, then returns Z expectations to the classical head.
    """

    def __init__(self, num_features: int, depth: int = 1, seed: int = 144):
        if isinstance(num_features, bool) or not isinstance(num_features, int) or num_features < 1:
            raise ValueError("num_features must be a positive integer")
        if isinstance(depth, bool) or not isinstance(depth, int) or depth < 1:
            raise ValueError("depth must be a positive integer")
        self.num_features = num_features
        self.depth = depth
        rng = random.Random(seed)
        self.theta = [
            [rng.uniform(-0.12, 0.12) for _ in range(num_features)]
            for _ in range(depth)
        ]
        self.weights = [rng.uniform(-0.12, 0.12) for _ in range(num_features)]
        self.bias = 0.0
        self.training_steps = 0

    def _features(self, inputs: Sequence[float], theta: list[list[float]] | None = None) -> list[float]:
        if len(inputs) != self.num_features:
            raise ValueError(f"expected {self.num_features} input features")
        x = [float(value) for value in inputs]
        if not all(math.isfinite(value) for value in x):
            raise ValueError("input features must be finite")
        params = self.theta if theta is None else theta
        circuit = Circuit(self.num_features, "hybrid-variational-feature-map")
        for q, value in enumerate(x):
            circuit.ry(q, value)
        for layer in params:
            for q, angle in enumerate(layer):
                circuit.ry(q, angle)
            for q in range(self.num_features - 1):
                circuit.cx(q, q + 1)
        return _expectation_z(simulate_statevector(circuit), self.num_features)

    def predict_proba(self, inputs: Sequence[float]) -> float:
        features = self._features(inputs)
        logit = self.bias + sum(w * value for w, value in zip(self.weights, features))
        return _sigmoid(logit)

    def predict(self, inputs: Sequence[float], threshold: float = 0.5) -> int:
        if not 0.0 < threshold < 1.0:
            raise ValueError("threshold must be between zero and one")
        return int(self.predict_proba(inputs) >= threshold)

    @staticmethod
    def _loss(probability: float, target: float) -> float:
        p = min(max(probability, 1e-12), 1.0 - 1e-12)
        return -(target * math.log(p) + (1.0 - target) * math.log(1.0 - p))

    def loss(self, samples: Sequence[Sequence[float]], labels: Sequence[int]) -> float:
        if not samples or len(samples) != len(labels):
            raise ValueError("samples and labels must have the same non-zero length")
        return sum(self._loss(self.predict_proba(x), float(y))
                   for x, y in zip(samples, labels)) / len(samples)

    def fit(
        self,
        samples: Sequence[Sequence[float]],
        labels: Sequence[int],
        *,
        epochs: int = 100,
        learning_rate: float = 0.08,
    ) -> list[float]:
        if not samples or len(samples) != len(labels):
            raise ValueError("samples and labels must have the same non-zero length")
        if isinstance(epochs, bool) or not isinstance(epochs, int) or epochs < 1:
            raise ValueError("epochs must be a positive integer")
        if not math.isfinite(learning_rate) or learning_rate <= 0:
            raise ValueError("learning_rate must be finite and positive")
        targets = [float(y) for y in labels]
        if any(y not in (0.0, 1.0) for y in targets):
            raise ValueError("binary labels must be 0 or 1")
        for sample in samples:
            if len(sample) != self.num_features:
                raise ValueError(f"each sample must contain {self.num_features} features")

        history: list[float] = []
        shift = math.pi / 2.0
        for _ in range(epochs):
            grad_w = [0.0] * self.num_features
            grad_theta = [[0.0] * self.num_features for _ in range(self.depth)]
            grad_bias = 0.0
            old_weights = list(self.weights)

            for sample, target in zip(samples, targets):
                features = self._features(sample)
                probability = _sigmoid(self.bias + sum(w * z for w, z in zip(old_weights, features)))
                delta = probability - target
                grad_bias += delta
                for q in range(self.num_features):
                    grad_w[q] += delta * features[q]

                for layer_index in range(self.depth):
                    for parameter_index in range(self.num_features):
                        plus = [list(layer) for layer in self.theta]
                        minus = [list(layer) for layer in self.theta]
                        plus[layer_index][parameter_index] += shift
                        minus[layer_index][parameter_index] -= shift
                        f_plus = self._features(sample, plus)
                        f_minus = self._features(sample, minus)
                        derivative_logit = sum(
                            old_weights[q] * 0.5 * (f_plus[q] - f_minus[q])
                            for q in range(self.num_features)
                        )
                        grad_theta[layer_index][parameter_index] += delta * derivative_logit

            scale = 1.0 / len(samples)
            self.weights = [w - learning_rate * g * scale for w, g in zip(self.weights, grad_w)]
            self.bias -= learning_rate * grad_bias * scale
            for layer_index in range(self.depth):
                for q in range(self.num_features):
                    self.theta[layer_index][q] -= (
                        learning_rate * grad_theta[layer_index][q] * scale
                    )
            self.training_steps += 1
            history.append(self.loss(samples, labels))
        return history

    def to_dict(self) -> dict:
        return {
            "model": "hybrid-variational-quantum-classifier",
            "model_version": "0.1.0",
            "num_features": self.num_features,
            "depth": self.depth,
            "theta": [list(layer) for layer in self.theta],
            "classical_weights": list(self.weights),
            "classical_bias": self.bias,
            "training_steps": self.training_steps,
            "execution_kind": "EMULATION",
            "hardware_execution": False,
            "gradient_method": "parameter-shift",
        }


class HybridQuantumNeuralNetwork(HybridQuantumClassifier):
    """A one-hidden-layer MLP whose inputs are variational-circuit observables.

    Backpropagation trains the classical hidden/output layers; the parameter-
    shift rule propagates the loss gradient into the circuit's trainable RY
    angles. This is a small, dependency-free reference implementation.
    """

    def __init__(
        self,
        num_features: int,
        hidden_units: int = 4,
        depth: int = 1,
        seed: int = 144,
    ):
        if isinstance(hidden_units, bool) or not isinstance(hidden_units, int) or hidden_units < 1:
            raise ValueError("hidden_units must be a positive integer")
        super().__init__(num_features=num_features, depth=depth, seed=seed)
        rng = random.Random(seed + 1)
        self.hidden_units = hidden_units
        self.hidden_weights = [
            [rng.uniform(-0.25, 0.25) for _ in range(num_features)]
            for _ in range(hidden_units)
        ]
        self.hidden_biases = [0.0] * hidden_units
        self.output_weights = [rng.uniform(-0.25, 0.25) for _ in range(hidden_units)]
        self.output_bias = 0.0

    def _forward(self, inputs: Sequence[float]) -> tuple[list[float], list[float], float]:
        features = self._features(inputs)
        hidden = [
            math.tanh(bias + sum(w * x for w, x in zip(row, features)))
            for row, bias in zip(self.hidden_weights, self.hidden_biases)
        ]
        probability = _sigmoid(
            self.output_bias + sum(w * h for w, h in zip(self.output_weights, hidden))
        )
        return features, hidden, probability

    def predict_proba(self, inputs: Sequence[float]) -> float:
        return self._forward(inputs)[2]

    def fit(
        self,
        samples: Sequence[Sequence[float]],
        labels: Sequence[int],
        *,
        epochs: int = 100,
        learning_rate: float = 0.08,
    ) -> list[float]:
        if not samples or len(samples) != len(labels):
            raise ValueError("samples and labels must have the same non-zero length")
        if isinstance(epochs, bool) or not isinstance(epochs, int) or epochs < 1:
            raise ValueError("epochs must be a positive integer")
        if not math.isfinite(learning_rate) or learning_rate <= 0:
            raise ValueError("learning_rate must be finite and positive")
        targets = [float(y) for y in labels]
        if any(y not in (0.0, 1.0) for y in targets):
            raise ValueError("binary labels must be 0 or 1")
        for sample in samples:
            if len(sample) != self.num_features:
                raise ValueError(f"each sample must contain {self.num_features} features")

        history: list[float] = []
        shift = math.pi / 2.0
        for _ in range(epochs):
            grad_hidden_weights = [[0.0] * self.num_features for _ in range(self.hidden_units)]
            grad_hidden_biases = [0.0] * self.hidden_units
            grad_output_weights = [0.0] * self.hidden_units
            grad_output_bias = 0.0
            grad_theta = [[0.0] * self.num_features for _ in range(self.depth)]

            old_output_weights = list(self.output_weights)
            old_hidden_weights = [list(row) for row in self.hidden_weights]

            for sample, target in zip(samples, targets):
                features, hidden, probability = self._forward(sample)
                delta_output = probability - target
                grad_output_bias += delta_output
                for h in range(self.hidden_units):
                    grad_output_weights[h] += delta_output * hidden[h]

                delta_hidden = [
                    delta_output * old_output_weights[h] * (1.0 - hidden[h] ** 2)
                    for h in range(self.hidden_units)
                ]
                for h in range(self.hidden_units):
                    grad_hidden_biases[h] += delta_hidden[h]
                    for q in range(self.num_features):
                        grad_hidden_weights[h][q] += delta_hidden[h] * features[q]

                dlogit_dfeatures = [
                    sum(
                        old_output_weights[h] * (1.0 - hidden[h] ** 2)
                        * old_hidden_weights[h][q]
                        for h in range(self.hidden_units)
                    )
                    for q in range(self.num_features)
                ]
                for layer_index in range(self.depth):
                    for parameter_index in range(self.num_features):
                        plus = [list(layer) for layer in self.theta]
                        minus = [list(layer) for layer in self.theta]
                        plus[layer_index][parameter_index] += shift
                        minus[layer_index][parameter_index] -= shift
                        f_plus = self._features(sample, plus)
                        f_minus = self._features(sample, minus)
                        derivative_logit = sum(
                            dlogit_dfeatures[q] * 0.5 * (f_plus[q] - f_minus[q])
                            for q in range(self.num_features)
                        )
                        grad_theta[layer_index][parameter_index] += (
                            delta_output * derivative_logit
                        )

            scale = 1.0 / len(samples)
            self.output_weights = [
                w - learning_rate * g * scale
                for w, g in zip(self.output_weights, grad_output_weights)
            ]
            self.output_bias -= learning_rate * grad_output_bias * scale
            self.hidden_biases = [
                b - learning_rate * g * scale
                for b, g in zip(self.hidden_biases, grad_hidden_biases)
            ]
            self.hidden_weights = [
                [w - learning_rate * g * scale for w, g in zip(row, grad_row)]
                for row, grad_row in zip(self.hidden_weights, grad_hidden_weights)
            ]
            for layer_index in range(self.depth):
                for q in range(self.num_features):
                    self.theta[layer_index][q] -= (
                        learning_rate * grad_theta[layer_index][q] * scale
                    )
            self.training_steps += 1
            history.append(self.loss(samples, labels))
        return history

    def to_dict(self) -> dict:
        return {
            "model": "hybrid-variational-quantum-neural-network",
            "model_version": "0.1.0",
            "num_features": self.num_features,
            "hidden_units": self.hidden_units,
            "depth": self.depth,
            "theta": [list(layer) for layer in self.theta],
            "hidden_weights": [list(row) for row in self.hidden_weights],
            "hidden_biases": list(self.hidden_biases),
            "output_weights": list(self.output_weights),
            "output_bias": self.output_bias,
            "training_steps": self.training_steps,
            "execution_kind": "EMULATION",
            "hardware_execution": False,
            "gradient_method": "classical-backpropagation+parameter-shift",
        }
