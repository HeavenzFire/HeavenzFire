"""Seeded NumPy greedy/restart/local-improvement MIS baseline."""
from __future__ import annotations
import numpy as np, time
from verify import validate_adjacency, verify_independent_set

def _improve_one_for_two(adjacency, selected):
    n = len(adjacency)
    chosen = set(selected)
    changed = True
    while changed:
        changed = False
        excluded = [v for v in range(n) if v not in chosen]
        for old in sorted(chosen):
            remaining = chosen - {old}
            candidates = [v for v in excluded if all(not adjacency[v][u] for u in remaining)]
            for ix, a in enumerate(candidates):
                for b in candidates[ix + 1:]:
                    if not adjacency[a][b]:
                        chosen = remaining | {a, b}
                        changed = True
                        break
                if changed: break
            if changed: break
    return tuple(sorted(chosen))

def solve_numpy(adjacency, *, seed: int, restarts: int = 128, time_limit: float = 30.0):
    n = validate_adjacency(adjacency)
    if type(seed) is not int:
        raise ValueError("seed must be an integer")
    if type(restarts) is not int or not 1 <= restarts <= 10000:
        raise ValueError("restarts must be in [1,10000]")
    if not isinstance(time_limit, (int, float)) or isinstance(time_limit, bool) or not np.isfinite(time_limit) or time_limit <= 0:
        raise ValueError("time_limit must be positive and finite")
    graph = np.asarray(adjacency, dtype=np.uint8)
    degrees = graph.sum(axis=1)
    rng = np.random.default_rng(seed)
    best = ()
    started = time.perf_counter()
    restarts_completed = 0
    for _ in range(restarts):
        if time.perf_counter() - started >= time_limit:
            break
        tie = rng.random(n)
        order = sorted(range(n), key=lambda v: (int(degrees[v]), float(tie[v])))
        chosen = []
        for vertex in order:
            if all(graph[vertex, other] == 0 for other in chosen):
                chosen.append(vertex)
        candidate = _improve_one_for_two(graph, chosen)
        check = verify_independent_set(graph, candidate)
        if not check["feasible"]:
            raise AssertionError("internal NumPy baseline produced an infeasible set")
        restarts_completed += 1
        if len(candidate) > len(best):
            best = candidate
    return {"method": "HeavenzFire NumPy greedy + seeded restarts + 1-for-2 local improvement",
            "selected": list(best), "size": len(best), "feasible": True,
            "restarts_requested": restarts, "restarts_completed": restarts_completed,
            "time_limit_seconds": float(time_limit), "seed": seed}
