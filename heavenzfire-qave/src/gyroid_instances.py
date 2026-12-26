"""Deterministic Gyroid-slice MIS instance generation (classical preprocessing)."""
from __future__ import annotations
from dataclasses import dataclass
import hashlib, json, math
import numpy as np

GRID_SIZE = 64
LEVEL_THRESHOLD = 0.35
EDGE_RADIUS = 0.65
TAU = 2.0 * math.pi

@dataclass(frozen=True)
class GyroidMISInstance:
    n: int
    seed: int
    points: tuple[tuple[float, float], ...]
    adjacency: tuple[tuple[int, ...], ...]
    eligible_count: int
    graph_sha256: str

    @property
    def edges(self) -> tuple[tuple[int, int], ...]:
        return tuple((i, j) for i in range(self.n) for j in range(i + 1, self.n)
                     if self.adjacency[i][j])

    def as_dict(self) -> dict:
        return {"schema": "heavenzfire.qave.gyroid-mis-instance.v1",
                "n": self.n, "seed": self.seed, "grid_size": GRID_SIZE,
                "level_threshold": LEVEL_THRESHOLD, "edge_radius": EDGE_RADIUS,
                "distance_metric": "ordinary_euclidean_no_periodic_wrap",
                "eligible_count": self.eligible_count,
                "points": [list(p) for p in self.points],
                "adjacency": [list(row) for row in self.adjacency],
                "edges": [list(e) for e in self.edges],
                "adjacency_sha256": self.graph_sha256}

def gyroid_slice(x, y):
    """g(x,y,0) = sin(x)cos(y) + sin(y), the canonical repository gyroid slice."""
    return np.sin(x) * np.cos(y) + np.sin(y)

def build_adjacency(points, radius: float = EDGE_RADIUS):
    if not isinstance(radius, (int, float)) or isinstance(radius, bool) or not math.isfinite(radius) or radius <= 0:
        raise ValueError("radius must be a positive finite number")
    pts = tuple((float(p[0]), float(p[1])) for p in points)
    if any(not math.isfinite(v) for p in pts for v in p):
        raise ValueError("point coordinates must be finite")
    n = len(pts)
    matrix = [[0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            # Deliberately ordinary Euclidean distance: no periodic wrapping.
            if math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) <= radius:
                matrix[i][j] = matrix[j][i] = 1
    return tuple(tuple(row) for row in matrix)

def adjacency_digest(adjacency) -> str:
    payload = json.dumps(adjacency, separators=(",", ":"), ensure_ascii=True).encode("ascii")
    return hashlib.sha256(payload).hexdigest()

def generate_instance(n: int, seed: int, *, grid_size: int = GRID_SIZE,
                      threshold: float = LEVEL_THRESHOLD, radius: float = EDGE_RADIUS) -> GyroidMISInstance:
    if type(n) is not int or not 1 <= n <= 64:
        raise ValueError("n must be an integer in [1,64]")
    if type(seed) is not int or not -(2**63) <= seed < 2**63:
        raise ValueError("seed must be a signed 64-bit integer")
    if type(grid_size) is not int or grid_size < 2 or grid_size > 1024:
        raise ValueError("grid_size must be an integer in [2,1024]")
    if not isinstance(threshold, (int, float)) or isinstance(threshold, bool) or not math.isfinite(threshold) or threshold <= 0:
        raise ValueError("threshold must be positive and finite")
    coordinates = np.arange(grid_size, dtype=np.float64) * (TAU / grid_size)
    xx, yy = np.meshgrid(coordinates, coordinates, indexing="ij")
    eligible = np.argwhere(np.abs(gyroid_slice(xx, yy)) <= threshold)
    if len(eligible) < n:
        raise RuntimeError(f"only {len(eligible)} eligible grid points; {n} requested")
    rng = np.random.default_rng(seed)
    chosen = eligible[rng.choice(len(eligible), size=n, replace=False)]
    points = tuple((float(coordinates[int(i)]), float(coordinates[int(j)])) for i, j in chosen)
    adjacency = build_adjacency(points, radius)
    return GyroidMISInstance(n, seed, points, adjacency, int(len(eligible)), adjacency_digest(adjacency))
