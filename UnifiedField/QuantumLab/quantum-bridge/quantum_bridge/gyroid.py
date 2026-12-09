"""Periodic gyroid geometry for deterministic circuit-coupling proposals.

This ports the normalized 3-torus gyroid field and affinity heuristic used by
UnifiedField's tensor-gyroidial mesh planner. The resulting pairs are circuit
design proposals only; they do not represent physical device connections.
"""
from __future__ import annotations
import math
from collections.abc import Sequence

from .core import MAX_QUBITS

TAU = 2.0 * math.pi
DEFAULT_GYROID_COORDINATES = (
    (0.02, 0.20, 0.40),
    (0.98, 0.20, 0.40),
    (0.25, 0.25, 0.25),
    (0.08, 0.24, 0.42),
)

def _coordinate(value: Sequence[float]) -> tuple[float, float, float]:
    if not isinstance(value, (tuple, list)) or len(value) != 3:
        raise ValueError("each gyroid coordinate must be a 3-tuple")
    if any(isinstance(v, bool) or not isinstance(v, (int, float)) for v in value):
        raise ValueError("gyroid coordinates must contain numeric values, not booleans")
    result = tuple(float(v) for v in value)
    if not all(math.isfinite(v) and 0.0 <= v <= 1.0 for v in result):
        raise ValueError("gyroid coordinates must be finite and normalized to [0, 1]")
    return result

def gyroid_field(position: Sequence[float]) -> float:
    """Evaluate the triply-periodic gyroid implicit field in a unit cell."""
    x, y, z = (value * TAU for value in _coordinate(position))
    return (math.sin(x) * math.cos(y) + math.sin(y) * math.cos(z)
            + math.sin(z) * math.cos(x))

def toroidal_distance(a: Sequence[float], b: Sequence[float]) -> float:
    """Euclidean distance with periodic wraparound on the 3-torus."""
    aa, bb = _coordinate(a), _coordinate(b)
    delta = tuple(min(abs(x-y), 1.0-abs(x-y)) for x,y in zip(aa,bb))
    return math.sqrt(sum(value*value for value in delta))

def _radical_inverse(index: int, base: int) -> float:
    value, factor = 0.0, 1.0 / base
    while index:
        index, digit = divmod(index, base)
        value += digit * factor
        factor /= base
    return value

def default_coordinates(num_qubits: int) -> tuple[tuple[float, float, float], ...]:
    """Return the shared four-node design layout, extended deterministically."""
    if isinstance(num_qubits, bool) or not isinstance(num_qubits, int) or num_qubits < 2:
        raise ValueError("num_qubits must be an integer >= 2")
    points = list(DEFAULT_GYROID_COORDINATES[:num_qubits])
    for index in range(len(points) + 1, num_qubits + 1):
        points.append((_radical_inverse(index, 2), _radical_inverse(index, 3),
                       _radical_inverse(index, 5)))
    return tuple(points)

def gyroid_couplings(
    num_qubits: int, *, coordinates: Sequence[Sequence[float]] | None = None,
    max_neighbors: int = 2, max_distance: float = 0.55,
    surface_tolerance: float = 0.9, spatial_weight: float = 0.6,
    surface_weight: float = 0.4,
) -> list[tuple[int, int]]:
    """Build deterministic undirected qubit pairs from tensor-gyroid affinity."""
    if isinstance(num_qubits, bool) or not isinstance(num_qubits, int) or not 2 <= num_qubits <= MAX_QUBITS:
        raise ValueError(f"num_qubits must be an integer from 2 to {MAX_QUBITS}")
    if isinstance(max_neighbors, bool) or not isinstance(max_neighbors, int) or not 1 <= max_neighbors <= 16:
        raise ValueError("max_neighbors must be an integer from 1 to 16")
    if isinstance(max_distance, bool) or not isinstance(max_distance, (int, float)) or not math.isfinite(max_distance) or not 0 < max_distance <= math.sqrt(3) / 2:
        raise ValueError("max_distance must be in (0, sqrt(3)/2]")
    if isinstance(surface_tolerance, bool) or not isinstance(surface_tolerance, (int, float)) or not math.isfinite(surface_tolerance) or not 0 < surface_tolerance <= 1.5:
        raise ValueError("surface_tolerance must be in (0, 1.5]")
    if (isinstance(spatial_weight, bool) or not isinstance(spatial_weight, (int, float))
            or isinstance(surface_weight, bool) or not isinstance(surface_weight, (int, float))
            or not math.isfinite(spatial_weight) or spatial_weight < 0
            or not math.isfinite(surface_weight) or surface_weight < 0
            or spatial_weight + surface_weight == 0):
        raise ValueError("affinity weights must be non-negative and not both zero")
    coords = default_coordinates(num_qubits) if coordinates is None else tuple(_coordinate(p) for p in coordinates)
    if len(coords) != num_qubits:
        raise ValueError("coordinates length must equal num_qubits")
    total = spatial_weight + surface_weight
    sw, fw = spatial_weight / total, surface_weight / total
    fields = [gyroid_field(point) for point in coords]
    candidates = []
    for source in range(num_qubits):
        for target in range(source + 1, num_qubits):
            distance = toroidal_distance(coords[source], coords[target])
            if distance > max_distance:
                continue
            residual = (abs(fields[source]) + abs(fields[target])) / 2.0
            spatial = max(0.0, 1.0 - distance / max_distance)
            surface = max(0.0, 1.0 - residual / surface_tolerance)
            affinity = sw * spatial + fw * surface
            if affinity > 0:
                candidates.append((affinity, distance, source, target))
    candidates.sort(key=lambda item: (-item[0], item[1], item[2], item[3]))

    # First build a maximum-affinity spanning forest, then fill remaining
    # degree budget with the next strongest edges. This prevents the union of
    # per-node nearest-neighbor proposals from silently creating hubs.
    parent = list(range(num_qubits))
    degree = [0] * num_qubits
    proposed: set[tuple[int, int]] = set()

    def root(node: int) -> int:
        while parent[node] != node:
            parent[node] = parent[parent[node]]
            node = parent[node]
        return node

    for _, _, source, target in candidates:
        if degree[source] >= max_neighbors or degree[target] >= max_neighbors:
            continue
        left, right = root(source), root(target)
        if left != right:
            parent[left] = right
            proposed.add((source, target))
            degree[source] += 1
            degree[target] += 1

    for _, _, source, target in candidates:
        edge = (source, target)
        if edge in proposed or degree[source] >= max_neighbors or degree[target] >= max_neighbors:
            continue
        proposed.add(edge)
        degree[source] += 1
        degree[target] += 1

    return sorted(proposed)
