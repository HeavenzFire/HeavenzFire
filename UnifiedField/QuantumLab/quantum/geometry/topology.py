"""Small deterministic graph builder using gyroid proximity as a classical heuristic."""
from __future__ import annotations

import math

from .gyroid_graph import gyroid_field, periodic_distance


def build_graph(nodes: list[dict], *, max_distance: float = 0.35, max_neighbors: int = 3) -> dict:
    if not isinstance(nodes, list) or not 1 <= len(nodes) <= 512:
        raise ValueError("nodes must contain 1 to 512 entries")
    if not isinstance(max_neighbors, int) or isinstance(max_neighbors, bool) or not 1 <= max_neighbors <= 16:
        raise ValueError("max_neighbors must be 1 to 16")
    if not isinstance(max_distance, (int, float)) or isinstance(max_distance, bool) or not 0 < max_distance <= 0.8660254038:
        raise ValueError("max_distance must be in (0, sqrt(3)/2]")
    seen = set()
    normalized = []
    for node in nodes:
        if not isinstance(node, dict) or not isinstance(node.get("id"), str) or not node["id"]:
            raise ValueError("each node requires a non-empty id")
        if node["id"] in seen:
            raise ValueError("node ids must be unique")
        seen.add(node["id"])
        pos = node.get("position")
        if not isinstance(pos, (list, tuple)) or len(pos) != 3 or any(
            not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v) or not 0 <= v <= 1
            for v in pos
        ):
            raise ValueError("node positions must be normalized 3-tuples")
        normalized.append({"id": node["id"], "position": tuple(float(v) for v in pos)})
    normalized.sort(key=lambda item: item["id"])
    edges = []
    for node in normalized:
        candidates = []
        for other in normalized:
            if node["id"] == other["id"]:
                continue
            distance = periodic_distance(node["position"], other["position"])
            residual = (abs(gyroid_field(*node["position"])) + abs(gyroid_field(*other["position"]))) / 2
            if distance <= max_distance:
                affinity = max(0.0, 1.0 - distance / max_distance) * 0.7 + max(0.0, 1.0 - residual) * 0.3
                candidates.append((affinity, distance, other["id"]))
        for affinity, distance, target in sorted(candidates, key=lambda x: (-x[0], x[1], x[2]))[:max_neighbors]:
            edges.append({"from": node["id"], "to": target,
                          "distance": round(distance, 8), "affinity": round(affinity, 8)})
    return {"schema": "heavenzfire.quantum.geometry-graph.v1", "mode": "PLAN_ONLY",
            "node_count": len(normalized), "edge_count": len(edges), "nodes": normalized,
            "edges": edges,
            "limitations": ["Classical heuristic graph only; not a quantum circuit or physical network.",
                            "Edges are proposals, not evidence of live connectivity."]}
