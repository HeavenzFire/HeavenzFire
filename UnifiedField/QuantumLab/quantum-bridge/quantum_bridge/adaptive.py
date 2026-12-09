"""Deterministic circuit-architecture search over the local emulation runtime."""
from __future__ import annotations
import math
import random
from collections.abc import Sequence
from .core import Circuit, simulate_statevector
from .gyroid import gyroid_couplings

def build_candidate(num_qubits: int, depth: int, topology: str, entangler: str, seed: int = 2026) -> Circuit:
    if num_qubits < 2 or depth < 0:
        raise ValueError("num_qubits must be >= 2 and depth must be >= 0")
    if topology not in {"chain", "ring", "alternating", "gyroid"}:
        raise ValueError("unsupported topology")
    if entangler not in {"CX", "CZ"}:
        raise ValueError("entangler must be CX or CZ")
    rng = random.Random(seed)
    circuit = Circuit(num_qubits, f"adaptive-{topology}-{entangler}-d{depth}")
    for q in range(num_qubits):
        circuit.ry(q, math.pi / 2.0)
    for layer in range(depth):
        for q in range(num_qubits):
            circuit.rz(q, rng.uniform(-0.8, 0.8))
            circuit.ry(q, rng.uniform(-0.8, 0.8))
        if topology == "chain":
            pairs = [(q, q + 1) for q in range(num_qubits - 1)]
        elif topology == "ring":
            pairs = [(q, (q + 1) % num_qubits) for q in range(num_qubits)]
        elif topology == "alternating":
            pairs = ([(q, q + 1) for q in range(0, num_qubits - 1, 2)]
                     if layer % 2 == 0 else
                     [(q, q + 1) for q in range(1, num_qubits - 1, 2)])
        else:
            pairs = gyroid_couplings(num_qubits)
        for control, target in pairs:
            getattr(circuit, "cx" if entangler == "CX" else "cz")(control, target)
    return circuit

def z_observables(state: Sequence[complex], num_qubits: int) -> list[float]:
    """Return all non-identity one- and two-qubit Z-string expectations."""
    masks = [1 << q for q in range(num_qubits)]
    masks += [(1 << a) | (1 << b) for a in range(num_qubits) for b in range(a + 1, num_qubits)]
    values = [0.0] * len(masks)
    for basis, amp in enumerate(state):
        probability = abs(amp) ** 2
        for i, mask in enumerate(masks):
            values[i] += probability * (-1.0 if (basis & mask).bit_count() % 2 else 1.0)
    return values

def circuit_features(inputs: Sequence[float], circuit: Circuit) -> list[float]:
    if len(inputs) != circuit.num_qubits:
        raise ValueError("input length must equal circuit qubit count")
    if not all(math.isfinite(float(x)) for x in inputs):
        raise ValueError("inputs must be finite")
    encoded = Circuit(circuit.num_qubits, circuit.name + "-encoded")
    for q, value in enumerate(inputs):
        encoded.ry(q, float(value))
    for op in circuit.operations:
        if op["gate"] == "RY": encoded.ry(op["target"], op["angle"])
        elif op["gate"] == "RZ": encoded.rz(op["target"], op["angle"])
        elif op["gate"] == "CX": encoded.cx(op["control"], op["target"])
        elif op["gate"] == "CZ": encoded.cz(op["control"], op["target"])
    return z_observables(simulate_statevector(encoded), encoded.num_qubits)

def _sigmoid(x: float) -> float:
    if x >= 0:
        z = math.exp(-min(x, 700)); return 1.0 / (1.0 + z)
    z = math.exp(max(x, -700)); return z / (1.0 + z)

class LogisticReadout:
    """Small deterministic logistic readout used identically for all candidates."""
    def __init__(self, width: int):
        self.weights = [0.0] * width
        self.bias = 0.0
    def fit(self, features, labels, epochs: int = 220, lr: float = 0.12):
        for _ in range(epochs):
            gw = [0.0] * len(self.weights); gb = 0.0
            for row, label in zip(features, labels):
                delta = _sigmoid(self.bias + sum(w*x for w,x in zip(self.weights,row))) - label
                gb += delta
                for j, x in enumerate(row): gw[j] += delta*x
            scale = 1.0 / len(labels)
            self.weights = [w - lr*g*scale for w,g in zip(self.weights,gw)]
            self.bias -= lr*gb*scale
        return self
    def predict(self, row):
        return int(_sigmoid(self.bias + sum(w*x for w,x in zip(self.weights,row))) >= 0.5)

def accuracy(model: LogisticReadout, features, labels) -> float:
    return sum(model.predict(row) == y for row,y in zip(features,labels)) / len(labels)

def search_architectures(train_x, train_y, validation_x, validation_y, *, seed: int = 2026):
    """Evaluate a bounded grammar; select by validation accuracy, then gate count."""
    candidates = []
    for depth in (0, 1, 2):
        for topology in ("chain", "ring", "alternating", "gyroid"):
            for entangler in ("CX", "CZ"):
                circuit = build_candidate(4, depth, topology, entangler, seed)
                train_f = [circuit_features(x, circuit) for x in train_x]
                val_f = [circuit_features(x, circuit) for x in validation_x]
                model = LogisticReadout(len(train_f[0])).fit(train_f, train_y)
                val_acc = accuracy(model, val_f, validation_y)
                candidates.append({
                    "circuit": circuit, "model": model, "validation_accuracy": val_acc,
                    "gate_count": len(circuit.operations), "depth": depth,
                    "topology": topology, "entangler": entangler,
                    "coupling_pairs": sorted({tuple(sorted((op["control"], op["target"])))
                        for op in circuit.operations if op["gate"] in {"CX", "CZ"}}),
                    "train_features": train_f, "validation_features": val_f,
                })
    candidates.sort(key=lambda item: (-item["validation_accuracy"], item["gate_count"],
                                      item["depth"], item["topology"], item["entangler"]))
    return candidates[0], candidates
