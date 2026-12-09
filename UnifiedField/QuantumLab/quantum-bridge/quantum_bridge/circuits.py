"""Composable parameterized circuit families for the local quantum emulation runtime."""
from __future__ import annotations

import math
from collections.abc import Sequence

from .core import Circuit


def hardware_efficient_circuit(
    num_qubits: int,
    parameters: Sequence[Sequence[float]],
    *,
    circular_entanglement: bool = False,
) -> Circuit:
    """Build layered RY/RZ rotations with a linear or circular CX entangler.

    Each layer contains exactly two finite angles per qubit: (RY, RZ).
    """
    if not isinstance(parameters, Sequence) or not parameters:
        raise ValueError("parameters must contain at least one layer")
    circuit = Circuit(num_qubits, "hardware-efficient-ansatz")
    for layer_index, layer in enumerate(parameters):
        if len(layer) != 2 * num_qubits:
            raise ValueError(f"layer {layer_index} must contain {2 * num_qubits} angles")
        angles = [float(value) for value in layer]
        if not all(math.isfinite(value) for value in angles):
            raise ValueError("all ansatz parameters must be finite")
        for qubit in range(num_qubits):
            circuit.ry(qubit, angles[2 * qubit])
            circuit.rz(qubit, angles[2 * qubit + 1])
        for qubit in range(num_qubits - 1):
            circuit.cx(qubit, qubit + 1)
        if circular_entanglement and num_qubits > 2:
            circuit.cx(num_qubits - 1, 0)
    return circuit


def qaoa_maxcut_circuit(
    num_qubits: int,
    edges: Sequence[tuple[int, int]],
    gammas: Sequence[float],
    betas: Sequence[float],
) -> Circuit:
    """Build a QAOA MaxCut circuit using H, CX, RZ and RX gates.

    For each edge (u,v), CX-RZ(-gamma)-CX implements the ZZ cost unitary
    up to a global phase. Mixer rotations are RX(2*beta).
    """
    if not edges:
        raise ValueError("MaxCut graph must contain at least one edge")
    if not gammas or len(gammas) != len(betas):
        raise ValueError("gammas and betas must have the same non-zero depth")
    normalized_edges: list[tuple[int, int]] = []
    for edge in edges:
        if len(edge) != 2:
            raise ValueError("each edge must contain two qubit indices")
        u, v = edge
        if any(isinstance(q, bool) or not isinstance(q, int) for q in (u, v)):
            raise TypeError("edge indices must be integers")
        if not (0 <= u < num_qubits and 0 <= v < num_qubits) or u == v:
            raise ValueError("edge endpoints must be distinct valid qubits")
        normalized_edges.append((u, v))
    angles = [float(x) for x in list(gammas) + list(betas)]
    if not all(math.isfinite(x) for x in angles):
        raise ValueError("QAOA parameters must be finite")

    circuit = Circuit(num_qubits, "qaoa-maxcut")
    for q in range(num_qubits):
        circuit.h(q)
    for gamma, beta in zip(gammas, betas):
        for u, v in normalized_edges:
            circuit.cx(u, v).rz(v, -float(gamma)).cx(u, v)
        for q in range(num_qubits):
            circuit.rx(q, 2.0 * float(beta))
    return circuit


def qft_circuit(num_qubits: int, *, inverse: bool = False) -> Circuit:
    """Build an n-qubit QFT or inverse QFT from H, RZ and CX primitives.

    Controlled-phase gates are decomposed into local RZ rotations and CX
    gates. The final bit-reversal swaps are decomposed into three CX gates.
    """
    if isinstance(inverse, bool) is False:
        raise TypeError("inverse must be a boolean")
    forward = Circuit(num_qubits, "quantum-fourier-transform")
    for target in range(num_qubits):
        forward.h(target)
        for control in range(target + 1, num_qubits):
            angle = math.pi / (2 ** (control - target))
            forward.rz(control, angle / 2.0)
            forward.rz(target, angle / 2.0)
            forward.cx(control, target)
            forward.rz(target, -angle / 2.0)
            forward.cx(control, target)
    for left in range(num_qubits // 2):
        right = num_qubits - 1 - left
        forward.cx(left, right).cx(right, left).cx(left, right)

    if not inverse:
        return forward

    result = Circuit(num_qubits, "inverse-quantum-fourier-transform")
    for operation in reversed(forward.operations):
        gate = operation["gate"]
        if gate == "H":
            result.h(operation["target"])
        elif gate == "CX":
            result.cx(operation["control"], operation["target"])
        elif gate == "RZ":
            result.rz(operation["target"], -operation["angle"])
        else:
            raise ValueError(f"cannot invert QFT primitive: {gate}")
    return result
