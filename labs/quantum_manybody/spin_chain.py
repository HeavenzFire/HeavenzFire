"""Pure-NumPy reference primitives for a preregistered frustrated XXZ-chain study.

This is classical numerical emulation, not a quantum device or quantum advantage.
"""
from __future__ import annotations
from dataclasses import dataclass
import numpy as np


@dataclass(frozen=True)
class SpinChain:
    n: int
    jxy: np.ndarray
    jz: np.ndarray
    j2: np.ndarray
    hz: np.ndarray

    def __post_init__(self):
        if not isinstance(self.n, int) or self.n < 2:
            raise ValueError("n must be an integer >= 2")
        expected = {"jxy": self.n - 1, "jz": self.n - 1,
                    "j2": self.n - 2, "hz": self.n}
        for name, length in expected.items():
            value = np.asarray(getattr(self, name), dtype=np.float64)
            if value.shape != (length,) or not np.all(np.isfinite(value)):
                raise ValueError(f"{name} must be a finite vector of length {length}")
            value = value.copy()
            value.setflags(write=False)
            object.__setattr__(self, name, value)


def make_instance(n: int, seed: int, shuffled: bool = False) -> SpinChain:
    """Create a fixed-disorder instance; shuffled preserves each coupling multiset."""
    if n < 2:
        raise ValueError("n must be >= 2")
    rng = np.random.default_rng(seed)
    jxy = 1.0 + rng.normal(0.0, 0.05, n - 1)
    jz = 1.2 + rng.normal(0.0, 0.05, n - 1)
    j2 = 0.35 + rng.normal(0.0, 0.03, n - 2)
    hz = 0.17 * np.where(np.arange(n) % 2 == 0, 1.0, -1.0)
    hz = hz + rng.normal(0.0, 0.02, n)
    if shuffled:
        jxy = jxy[rng.permutation(n - 1)]
        jz = jz[rng.permutation(n - 1)]
        j2 = j2[rng.permutation(n - 2)]
        hz = hz[rng.permutation(n)]
    return SpinChain(n, jxy, jz, j2, hz)


def diagonal_energies(model: SpinChain) -> np.ndarray:
    """Diagonal ZZ + longitudinal-field contribution in little-endian basis order."""
    states = np.arange(1 << model.n, dtype=np.uint64)
    z = 1.0 - 2.0 * ((states[:, None] >> np.arange(model.n, dtype=np.uint64)) & 1).astype(np.float64)
    out = z @ model.hz
    out += np.sum(model.jz[None, :] * z[:, :-1] * z[:, 1:], axis=1)
    out += np.sum(model.j2[None, :] * z[:, :-2] * z[:, 2:], axis=1)
    return out


def matvec(model: SpinChain, vector: np.ndarray) -> np.ndarray:
    """Apply H without constructing a dense 2**n by 2**n matrix."""
    dim = 1 << model.n
    v = np.asarray(vector, dtype=np.complex128)
    if v.shape != (dim,):
        raise ValueError(f"vector must have shape ({dim},)")
    states = np.arange(dim, dtype=np.uint64)
    out = diagonal_energies(model).astype(np.complex128) * v
    for i, coupling in enumerate(model.jxy):
        mask = (1 << i) | (1 << (i + 1))
        different = ((states >> i) ^ (states >> (i + 1))) & 1
        selected = different.astype(bool)
        swapped = states ^ mask
        out[selected] -= coupling * v[swapped[selected].astype(np.intp)]
    return out


def dense_hamiltonian(model: SpinChain) -> np.ndarray:
    """Small-system reference matrix, intended for tests and n <= 12."""
    dim = 1 << model.n
    eye = np.eye(dim, dtype=np.complex128)
    return np.column_stack([matvec(model, eye[:, k]) for k in range(dim)])


def lanczos_ground_state(model: SpinChain, seed: int = 0,
                         maxiter: int = 256, tol: float = 1e-10):
    """Fully reorthogonalized matrix-free Lanczos ground-state approximation."""
    dim = 1 << model.n
    if maxiter < 2 or tol <= 0:
        raise ValueError("maxiter >= 2 and tol > 0 required")
    rng = np.random.default_rng(seed)
    q = rng.normal(size=dim) + 1j * rng.normal(size=dim)
    q = q.astype(np.complex128)
    q /= np.linalg.norm(q)
    q_prev = np.zeros(dim, dtype=np.complex128)
    beta_prev = 0.0
    basis, alphas, betas = [], [], []
    energy, residual = float("nan"), float("inf")
    ground, converged = q.copy(), False

    for _ in range(maxiter):
        basis.append(q.copy())
        z = matvec(model, q) - beta_prev * q_prev
        alpha = float(np.vdot(q, z).real)
        z -= alpha * q
        for old in basis:
            z -= np.vdot(old, z) * old
        beta = float(np.linalg.norm(z))
        alphas.append(alpha)
        tri = np.diag(np.asarray(alphas, dtype=np.float64))
        if betas:
            off = np.asarray(betas, dtype=np.float64)
            tri += np.diag(off, 1) + np.diag(off, -1)
        evals, evecs = np.linalg.eigh(tri)
        energy = float(evals[0])
        residual = beta * float(abs(evecs[-1, 0]))
        ground = np.zeros(dim, dtype=np.complex128)
        for weight, vector in zip(evecs[:, 0], basis):
            ground += weight * vector
        norm = np.linalg.norm(ground)
        if norm:
            ground /= norm
        if residual <= tol:
            converged = True
            break
        if beta <= np.finfo(float).eps:
            converged, residual = True, 0.0
            break
        betas.append(beta)
        q_prev, q = q, z / beta
        beta_prev = beta

    return {"energy": energy, "state": ground, "residual": residual,
            "iterations": len(alphas), "converged": converged}


def z_basis_samples(state: np.ndarray, n: int, shots: int, seed: int) -> dict[str, int]:
    """Draw reproducible Z-basis bitstrings from a normalized state."""
    amplitudes = np.asarray(state, dtype=np.complex128)
    if amplitudes.shape != (1 << n,) or shots < 1:
        raise ValueError("invalid state dimension or shot count")
    probs = np.abs(amplitudes) ** 2
    total = float(probs.sum())
    if not np.isfinite(total) or not np.isclose(total, 1.0, atol=1e-9):
        raise ValueError("state probabilities must sum to one")
    draws = np.random.default_rng(seed).choice(1 << n, size=shots, p=probs)
    counts: dict[str, int] = {}
    for item in draws:
        key = format(int(item), f"0{n}b")
        counts[key] = counts.get(key, 0) + 1
    return counts
