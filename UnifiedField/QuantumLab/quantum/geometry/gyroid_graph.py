"""Classical gyroid implicit-field and periodic graph utilities."""
from __future__ import annotations
import math

TAU = 2.0 * math.pi


def gyroid_field(x: float, y: float, z: float) -> float:
    values = (x, y, z)
    if any(not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v) for v in values):
        raise ValueError("gyroid coordinates must be finite numbers")
    x, y, z = (v * TAU for v in values)
    return math.sin(x) * math.cos(y) + math.sin(y) * math.cos(z) + math.sin(z) * math.cos(x)


def periodic_distance(a: tuple[float, float, float], b: tuple[float, float, float]) -> float:
    if len(a) != 3 or len(b) != 3:
        raise ValueError("periodic coordinates must be 3-tuples")
    if any(not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v) or not 0 <= v <= 1
           for point in (a, b) for v in point):
        raise ValueError("coordinates must be finite and normalized to [0,1]")
    delta = [min(abs(x-y), 1.0-abs(x-y)) for x, y in zip(a, b)]
    return math.sqrt(sum(v*v for v in delta))
