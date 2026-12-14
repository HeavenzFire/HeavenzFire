"""Small, dependency-light statevector simulator built only on NumPy.

Qubit 0 is the least-significant bit. State amplitudes are stored in computational
basis order: index |b[n-1]...b[0]> is the amplitude at that index.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Iterable, Sequence

import numpy as np

ComplexArray = np.ndarray


def _qubit(q: int, n: int) -> None:
    if not isinstance(q, (int, np.integer)) or q < 0 or q >= n:
        raise ValueError(f"qubit index {q!r} outside [0, {n})")


def _unitary(matrix: np.ndarray) -> np.ndarray:
    matrix = np.asarray(matrix, dtype=np.complex128)
    if matrix.shape != (2, 2):
        raise ValueError("single-qubit gate must be a 2x2 matrix")
    if not np.allclose(matrix.conj().T @ matrix, np.eye(2), atol=1e-10):
        raise ValueError("gate matrix must be unitary")
    return matrix


I = np.eye(2, dtype=np.complex128)
X = np.array([[0, 1], [1, 0]], dtype=np.complex128)
Y = np.array([[0, -1j], [1j, 0]], dtype=np.complex128)
Z = np.diag([1, -1]).astype(np.complex128)
H = np.array([[1, 1], [1, -1]], dtype=np.complex128) / np.sqrt(2)
S = np.diag([1, 1j]).astype(np.complex128)
T = np.diag([1, np.exp(1j * np.pi / 4)]).astype(np.complex128)


def RX(theta: float) -> np.ndarray:
    return np.cos(theta / 2) * I - 1j * np.sin(theta / 2) * X


def RY(theta: float) -> np.ndarray:
    return np.cos(theta / 2) * I - 1j * np.sin(theta / 2) * Y


def RZ(theta: float) -> np.ndarray:
    return np.diag([np.exp(-0.5j * theta), np.exp(0.5j * theta)])


class StateVector:
    """Pure quantum state simulator with little-endian qubit indexing."""

    def __init__(self, n_qubits: int, amplitudes: Sequence[complex] | None = None):
        if not isinstance(n_qubits, int) or n_qubits < 1:
            raise ValueError("n_qubits must be a positive integer")
        self.n_qubits = n_qubits
        dim = 1 << n_qubits
        if amplitudes is None:
            self.state = np.zeros(dim, dtype=np.complex128)
            self.state[0] = 1.0
        else:
            state = np.asarray(amplitudes, dtype=np.complex128)
            if state.shape != (dim,):
                raise ValueError(f"expected {dim} amplitudes")
            norm = np.linalg.norm(state)
            if not np.isfinite(norm) or norm == 0:
                raise ValueError("state must have a finite, non-zero norm")
            self.state = state.copy() / norm

    @property
    def dimension(self) -> int:
        return self.state.size

    def copy(self) -> "StateVector":
        return StateVector(self.n_qubits, self.state)

    def probabilities(self) -> np.ndarray:
        return np.abs(self.state) ** 2

    def apply_unitary(self, matrix: np.ndarray, target: int) -> "StateVector":
        _qubit(target, self.n_qubits)
        u = _unitary(matrix)
        mask = 1 << target
        zero = np.arange(self.dimension)[(np.arange(self.dimension) & mask) == 0]
        one = zero | mask
        a0, a1 = self.state[zero].copy(), self.state[one].copy()
        self.state[zero] = u[0, 0] * a0 + u[0, 1] * a1
        self.state[one] = u[1, 0] * a0 + u[1, 1] * a1
        return self

    def x(self, q: int) -> "StateVector": return self.apply_unitary(X, q)
    def y(self, q: int) -> "StateVector": return self.apply_unitary(Y, q)
    def z(self, q: int) -> "StateVector": return self.apply_unitary(Z, q)
    def h(self, q: int) -> "StateVector": return self.apply_unitary(H, q)
    def s(self, q: int) -> "StateVector": return self.apply_unitary(S, q)
    def t(self, q: int) -> "StateVector": return self.apply_unitary(T, q)
    def rx(self, q: int, theta: float) -> "StateVector": return self.apply_unitary(RX(theta), q)
    def ry(self, q: int, theta: float) -> "StateVector": return self.apply_unitary(RY(theta), q)
    def rz(self, q: int, theta: float) -> "StateVector": return self.apply_unitary(RZ(theta), q)

    def cnot(self, control: int, target: int) -> "StateVector":
        _qubit(control, self.n_qubits); _qubit(target, self.n_qubits)
        if control == target:
            raise ValueError("control and target must differ")
        c_mask, t_mask = 1 << control, 1 << target
        indices = np.arange(self.dimension)
        zero = indices[((indices & c_mask) != 0) & ((indices & t_mask) == 0)]
        one = zero | t_mask
        self.state[zero], self.state[one] = self.state[one].copy(), self.state[zero].copy()
        return self

    def cz(self, control: int, target: int) -> "StateVector":
        _qubit(control, self.n_qubits); _qubit(target, self.n_qubits)
        if control == target:
            raise ValueError("control and target must differ")
        mask = (1 << control) | (1 << target)
        indices = np.arange(self.dimension)
        self.state[(indices & mask) == mask] *= -1
        return self

    def swap(self, q0: int, q1: int) -> "StateVector":
        _qubit(q0, self.n_qubits); _qubit(q1, self.n_qubits)
        if q0 == q1:
            return self
        m0, m1 = 1 << q0, 1 << q1
        indices = np.arange(self.dimension)
        select = ((indices & m0) == 0) & ((indices & m1) != 0)
        left = indices[select]
        right = left ^ m0 ^ m1
        self.state[left], self.state[right] = self.state[right].copy(), self.state[left].copy()
        return self

    def measure(self, q: int, rng: np.random.Generator | None = None) -> int:
        """Sample and collapse one qubit; returns the measured computational bit."""
        _qubit(q, self.n_qubits)
        rng = rng or np.random.default_rng()
        mask = 1 << q
        indices = np.arange(self.dimension)
        p1 = float(self.probabilities()[(indices & mask) != 0].sum())
        bit = int(rng.random() < p1)
        keep = (indices & mask) != 0 if bit else (indices & mask) == 0
        self.state[~keep] = 0
        norm = np.linalg.norm(self.state)
        if norm == 0:
            raise RuntimeError("measurement selected a zero-probability branch")
        self.state /= norm
        return bit

    def sample(self, shots: int, rng: np.random.Generator | None = None) -> dict[str, int]:
        if not isinstance(shots, int) or shots < 1:
            raise ValueError("shots must be a positive integer")
        rng = rng or np.random.default_rng()
        outcomes = rng.choice(self.dimension, size=shots, p=self.probabilities())
        counts: dict[str, int] = {}
        for outcome in outcomes:
            key = format(int(outcome), f"0{self.n_qubits}b")
            counts[key] = counts.get(key, 0) + 1
        return counts

    def apply_kraus(self, operators: Iterable[np.ndarray], target: int,
                    rng: np.random.Generator | None = None) -> "StateVector":
        """Apply one stochastic Kraus trajectory, retaining a pure state."""
        _qubit(target, self.n_qubits)
        rng = rng or np.random.default_rng()
        candidates, weights = [], []
        for operator in operators:
            candidate = self.copy().apply_unitary_or_operator(operator, target)
            weight = float(np.vdot(candidate.state, candidate.state).real)
            if weight > 1e-15:
                candidates.append(candidate.state)
                weights.append(weight)
        total = sum(weights)
        if total <= 0:
            raise ValueError("Kraus operators produced no valid outcome")
        probabilities = np.asarray(weights) / total
        choice = int(rng.choice(len(candidates), p=probabilities))
        self.state = candidates[choice] / np.sqrt(weights[choice])
        return self

    def apply_unitary_or_operator(self, matrix: np.ndarray, target: int) -> "StateVector":
        """Internal non-unitary single-qubit operator application."""
        _qubit(target, self.n_qubits)
        op = np.asarray(matrix, dtype=np.complex128)
        if op.shape != (2, 2):
            raise ValueError("operator must be 2x2")
        mask = 1 << target
        indices = np.arange(self.dimension)
        zero = indices[(indices & mask) == 0]
        one = zero | mask
        a0, a1 = self.state[zero].copy(), self.state[one].copy()
        self.state[zero] = op[0, 0] * a0 + op[0, 1] * a1
        self.state[one] = op[1, 0] * a0 + op[1, 1] * a1
        return self


@dataclass
class NoiseModel:
    """Per-gate stochastic noise probabilities, applied as trajectories.

    Each field is a probability in [0, 1]. Depolarizing uses the channel
    (1-p)rho + p/3*(XrhoX + YrhoY + ZrhoZ).
    """
    bit_flip: float = 0.0
    phase_flip: float = 0.0
    depolarizing: float = 0.0
    amplitude_damping: float = 0.0

    def __post_init__(self) -> None:
        for name, value in vars(self).items():
            if not 0.0 <= value <= 1.0:
                raise ValueError(f"{name} probability must be in [0, 1]")

    def apply(self, state: StateVector, qubits: Iterable[int],
              rng: np.random.Generator) -> None:
        for q in qubits:
            if self.bit_flip:
                p = self.bit_flip
                state.apply_kraus([np.sqrt(1-p)*I, np.sqrt(p)*X], q, rng)
            if self.phase_flip:
                p = self.phase_flip
                state.apply_kraus([np.sqrt(1-p)*I, np.sqrt(p)*Z], q, rng)
            if self.depolarizing:
                p = self.depolarizing
                state.apply_kraus([np.sqrt(1-p)*I, np.sqrt(p/3)*X,
                                   np.sqrt(p/3)*Y, np.sqrt(p/3)*Z], q, rng)
            if self.amplitude_damping:
                g = self.amplitude_damping
                k0 = np.array([[1, 0], [0, np.sqrt(1-g)]], dtype=np.complex128)
                k1 = np.array([[0, np.sqrt(g)], [0, 0]], dtype=np.complex128)
                state.apply_kraus([k0, k1], q, rng)


@dataclass
class Circuit:
    """Minimal ordered circuit builder; gates execute in append order."""
    n_qubits: int
    operations: list[tuple] = field(default_factory=list)

    def __post_init__(self) -> None:
        if not isinstance(self.n_qubits, int) or self.n_qubits < 1:
            raise ValueError("n_qubits must be a positive integer")

    def _add(self, name: str, *args) -> "Circuit":
        self.operations.append((name, *args))
        return self

    def x(self, q: int) -> "Circuit": return self._add("x", q)
    def y(self, q: int) -> "Circuit": return self._add("y", q)
    def z(self, q: int) -> "Circuit": return self._add("z", q)
    def h(self, q: int) -> "Circuit": return self._add("h", q)
    def s(self, q: int) -> "Circuit": return self._add("s", q)
    def t(self, q: int) -> "Circuit": return self._add("t", q)
    def rx(self, q: int, theta: float) -> "Circuit": return self._add("rx", q, theta)
    def ry(self, q: int, theta: float) -> "Circuit": return self._add("ry", q, theta)
    def rz(self, q: int, theta: float) -> "Circuit": return self._add("rz", q, theta)
    def cnot(self, control: int, target: int) -> "Circuit": return self._add("cnot", control, target)
    def cz(self, control: int, target: int) -> "Circuit": return self._add("cz", control, target)
    def swap(self, q0: int, q1: int) -> "Circuit": return self._add("swap", q0, q1)

    def run(self, initial_state: StateVector | None = None,
            noise: NoiseModel | None = None,
            rng: np.random.Generator | None = None) -> StateVector:
        if initial_state is None:
            state = StateVector(self.n_qubits)
        else:
            if initial_state.n_qubits != self.n_qubits:
                raise ValueError("initial state qubit count does not match circuit")
            state = initial_state.copy()
        rng = rng or np.random.default_rng()
        for operation in self.operations:
            name, *args = operation
            getattr(state, name)(*args)
            if noise is not None:
                touched = args[:2] if name in ("cnot", "cz", "swap") else args[:1]
                noise.apply(state, touched, rng)
        return state
