"""Small NumPy-only research kernels for QEC and hybrid variational optimization.

This module is intentionally bounded and pedagogical. It does not model
circuit-level surface-code noise, fault-tolerant logical gates, or hardware.
"""
from __future__ import annotations

from dataclasses import dataclass
from itertools import combinations
from typing import Iterable

import numpy as np


# Rotated planar distance-3 CSS surface-code patch, data qubits row-major.
# Each pair of X/Z checks overlaps in an even number of data qubits.
_X_CHECKS = ((0, 1, 3, 4), (1, 2), (4, 5, 7, 8), (6, 7))
_Z_CHECKS = ((0, 3), (1, 2, 4, 5), (3, 4, 6, 7), (5, 8))
_LOGICAL_X = (0, 3, 6)
_LOGICAL_Z = (0, 1, 2)


def _parity(bits: Iterable[int]) -> int:
    return sum(bits) & 1


def _syndrome(error: frozenset[int], checks: tuple[tuple[int, ...], ...]) -> tuple[int, ...]:
    return tuple(_parity(q in error for q in check) for check in checks)


def _decoder_table(checks: tuple[tuple[int, ...], ...], n: int = 9) -> dict[tuple[int, ...], frozenset[int]]:
    """Build a deterministic minimum-weight lookup decoder for one Pauli type."""
    table: dict[tuple[int, ...], frozenset[int]] = {}
    for weight in range(n + 1):
        for candidate_tuple in combinations(range(n), weight):
            candidate = frozenset(candidate_tuple)
            syn = _syndrome(candidate, checks)
            incumbent = table.get(syn)
            if incumbent is None or (len(candidate), tuple(sorted(candidate))) < (len(incumbent), tuple(sorted(incumbent))):
                table[syn] = candidate
        # Every syndrome has a representative at the first weight at which it appears.
        if len(table) == (1 << len(checks)):
            break
    return table


_X_DECODER = _decoder_table(_Z_CHECKS)
_Z_DECODER = _decoder_table(_X_CHECKS)


@dataclass(frozen=True)
class SurfaceCodeResult:
    trials: int
    physical_error_rate: float
    x_logical_failures: int
    z_logical_failures: int

    @property
    def x_logical_error_rate(self) -> float:
        return self.x_logical_failures / self.trials

    @property
    def z_logical_error_rate(self) -> float:
        return self.z_logical_failures / self.trials


class RotatedSurfaceCodeD3:
    """Nine-data-qubit rotated planar CSS code with perfect syndrome readout."""

    distance = 3
    data_qubits = 9
    x_checks = _X_CHECKS
    z_checks = _Z_CHECKS
    logical_x = _LOGICAL_X
    logical_z = _LOGICAL_Z

    def correct_x(self, error: Iterable[int]) -> tuple[frozenset[int], tuple[int, ...]]:
        actual = frozenset(error)
        syn = _syndrome(actual, self.z_checks)
        correction = _X_DECODER[syn]
        residual = actual.symmetric_difference(correction)
        return residual, syn

    def correct_z(self, error: Iterable[int]) -> tuple[frozenset[int], tuple[int, ...]]:
        actual = frozenset(error)
        syn = _syndrome(actual, self.x_checks)
        correction = _Z_DECODER[syn]
        residual = actual.symmetric_difference(correction)
        return residual, syn

    def run_monte_carlo(self, error_rate: float, *, trials: int = 1000, seed: int = 7) -> SurfaceCodeResult:
        if not 0.0 <= error_rate <= 1.0:
            raise ValueError("error_rate must be in [0, 1]")
        if trials < 1:
            raise ValueError("trials must be positive")
        rng = np.random.default_rng(seed)
        x_fail = z_fail = 0
        for _ in range(trials):
            x_error = frozenset(np.flatnonzero(rng.random(9) < error_rate).tolist())
            z_error = frozenset(np.flatnonzero(rng.random(9) < error_rate).tolist())
            x_residual, _ = self.correct_x(x_error)
            z_residual, _ = self.correct_z(z_error)
            x_fail += _parity(q in x_residual for q in self.logical_z)
            z_fail += _parity(q in z_residual for q in self.logical_x)
        return SurfaceCodeResult(trials, error_rate, x_fail, z_fail)


def _validate_graph(num_qubits: int, edges: Iterable[tuple[int, int]]) -> tuple[tuple[int, int], ...]:
    if not 1 <= num_qubits <= 12:
        raise ValueError("num_qubits must be between 1 and 12")
    normalized = []
    for a, b in edges:
        if a == b or min(a, b) < 0 or max(a, b) >= num_qubits:
            raise ValueError("edges must connect distinct in-range qubits")
        edge = tuple(sorted((int(a), int(b))))
        if edge in normalized:
            raise ValueError("duplicate edge")
        normalized.append(edge)
    return tuple(normalized)


def _apply_ry(state: np.ndarray, qubit: int, theta: float) -> None:
    c, s = np.cos(theta / 2), np.sin(theta / 2)
    bit = 1 << qubit
    for base in range(0, state.size, 2 * bit):
        for offset in range(bit):
            i, j = base + offset, base + offset + bit
            a, b = state[i], state[j]
            state[i], state[j] = c * a - s * b, s * a + c * b


def _apply_rx(state: np.ndarray, qubit: int, theta: float) -> None:
    c, s = np.cos(theta / 2), -1j * np.sin(theta / 2)
    bit = 1 << qubit
    for base in range(0, state.size, 2 * bit):
        for offset in range(bit):
            i, j = base + offset, base + offset + bit
            a, b = state[i], state[j]
            state[i], state[j] = c * a + s * b, s * a + c * b


def _apply_cnot(state: np.ndarray, control: int, target: int) -> None:
    cb, tb = 1 << control, 1 << target
    for i in range(state.size):
        if i & cb and not i & tb:
            j = i | tb
            state[i], state[j] = state[j], state[i]


def _basis_costs(n: int, edges: tuple[tuple[int, int], ...]) -> np.ndarray:
    values = np.zeros(1 << n, dtype=float)
    for index in range(1 << n):
        values[index] = sum(((index >> a) ^ (index >> b)) & 1 for a, b in edges)
    return values


def qaoa_maxcut(
    num_qubits: int,
    edges: Iterable[tuple[int, int]],
    *,
    layers: int = 1,
    steps: int = 250,
    seed: int = 11,
    learning_rate: float = 0.08,
) -> dict:
    """Exact-statevector QAOA for small MaxCut graphs; deterministic SPSA loop."""
    graph = _validate_graph(num_qubits, edges)
    if not graph:
        raise ValueError("at least one edge is required")
    if not 1 <= layers <= 4 or steps < 1:
        raise ValueError("layers must be 1..4 and steps must be positive")
    rng = np.random.default_rng(seed)
    costs = _basis_costs(num_qubits, graph)
    params = rng.uniform(-0.25, 0.25, size=2 * layers)

    def expectation(theta: np.ndarray) -> float:
        state = np.full(1 << num_qubits, 1 / np.sqrt(1 << num_qubits), dtype=complex)
        for layer in range(layers):
            gamma, beta = theta[2 * layer], theta[2 * layer + 1]
            state *= np.exp(-1j * gamma * costs)
            for q in range(num_qubits):
                _apply_rx(state, q, 2 * beta)
        return float(np.sum(np.abs(state) ** 2 * costs).real)

    # SPSA maximization: two objective evaluations per iteration.
    best = expectation(params)
    best_params = params.copy()
    for k in range(steps):
        delta = rng.choice(np.array([-1.0, 1.0]), size=params.size)
        ck = 0.12 / ((k + 1) ** 0.101)
        ak = learning_rate / ((k + 1) ** 0.602)
        plus, minus = expectation(params + ck * delta), expectation(params - ck * delta)
        gradient = ((plus - minus) / (2 * ck)) * delta
        params = params + ak * gradient
        value = expectation(params)
        if value > best:
            best, best_params = value, params.copy()
    return {
        "algorithm": "QAOA",
        "objective": "expected_maxcut",
        "num_qubits": num_qubits,
        "edges": [list(e) for e in graph],
        "layers": layers,
        "steps": steps,
        "seed": seed,
        "best_expected_cut": best,
        "approximation_ratio": best / len(graph),
        "parameters": best_params.tolist(),
        "execution_mode": "numpy_statevector_simulation",
        "physical_qubits": False,
    }


def vqe_ising(
    num_qubits: int,
    fields: Iterable[float],
    couplings: Iterable[tuple[int, int, float]],
    *,
    steps: int = 300,
    seed: int = 19,
    learning_rate: float = 0.12,
) -> dict:
    """VQE for a diagonal Ising Hamiltonian using an RY + CNOT ansatz."""
    if not 1 <= num_qubits <= 12 or steps < 1:
        raise ValueError("num_qubits must be 1..12 and steps must be positive")
    h = np.asarray(tuple(fields), dtype=float)
    if h.shape != (num_qubits,) or not np.all(np.isfinite(h)):
        raise ValueError("fields must contain one finite value per qubit")
    terms = tuple((int(a), int(b), float(j)) for a, b, j in couplings)
    for a, b, j in terms:
        if a == b or min(a, b) < 0 or max(a, b) >= num_qubits or not np.isfinite(j):
            raise ValueError("invalid Ising coupling")
    basis = np.arange(1 << num_qubits)
    z = np.array([1 - 2 * ((basis >> q) & 1) for q in range(num_qubits)])
    energies = h @ z
    for a, b, coupling in terms:
        energies = energies + coupling * z[a] * z[b]

    rng = np.random.default_rng(seed)
    params = rng.uniform(-0.2, 0.2, size=num_qubits)

    def evaluate(theta: np.ndarray) -> float:
        state = np.zeros(1 << num_qubits, dtype=complex)
        state[0] = 1.0
        for q, angle in enumerate(theta):
            _apply_ry(state, q, float(angle))
        for a, b, _ in terms:
            _apply_cnot(state, a, b)
        return float(np.sum(np.abs(state) ** 2 * energies).real)

    initial = evaluate(params)
    current = initial
    for _ in range(steps):
        gradient = np.empty_like(params)
        shift = np.pi / 2
        for q in range(num_qubits):
            plus, minus = params.copy(), params.copy()
            plus[q] += shift
            minus[q] -= shift
            gradient[q] = (evaluate(plus) - evaluate(minus)) / 2
        rate = learning_rate
        accepted = False
        for _ in range(12):
            candidate = params - rate * gradient
            candidate_value = evaluate(candidate)
            if candidate_value <= current + 1e-12:
                params, current, accepted = candidate, candidate_value, True
                break
            rate *= 0.5
        if not accepted or np.linalg.norm(gradient) < 1e-8:
            break

    return {
        "algorithm": "VQE",
        "hamiltonian": "sum_i h_i Z_i + sum_(i,j) J_ij Z_i Z_j",
        "num_qubits": num_qubits,
        "steps": steps,
        "seed": seed,
        "initial_energy": initial,
        "best_energy": current,
        "parameters": params.tolist(),
        "execution_mode": "numpy_statevector_simulation",
        "physical_qubits": False,
        "ansatz_limit": "single RY layer followed by listed CNOT entanglers",
    }
