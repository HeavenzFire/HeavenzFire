"""Pinned SciPy/HiGHS exact MIS solver plus an independent exhaustive oracle."""
from __future__ import annotations
from itertools import product
import math
import numpy as np
import scipy
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import coo_matrix
from verify import validate_adjacency, verify_independent_set

def solve_exact(adjacency, *, time_limit: float = 30.0):
    n = validate_adjacency(adjacency)
    if not isinstance(time_limit, (int, float)) or isinstance(time_limit, bool) or not math.isfinite(time_limit) or time_limit <= 0:
        raise ValueError("time_limit must be positive")
    edges = [(i, j) for i in range(n) for j in range(i + 1, n) if adjacency[i][j]]
    if not edges:
        return {"method": "SciPy milp / HiGHS exact MIS", "solver_version": scipy.__version__,
                "status": "optimal_trivial_no_edges", "certified": True,
                "alpha": n, "selected": list(range(n)), "mip_gap": 0.0, "nodes": 0}
    rows = np.repeat(np.arange(len(edges)), 2)
    cols = np.asarray([v for edge in edges for v in edge], dtype=np.int32)
    data = np.ones(len(cols), dtype=np.float64)
    matrix = coo_matrix((data, (rows, cols)), shape=(len(edges), n)).tocsr()
    result = milp(c=-np.ones(n), integrality=np.ones(n),
                  bounds=Bounds(np.zeros(n), np.ones(n)),
                  constraints=LinearConstraint(matrix, -np.inf, np.ones(len(edges))),
                  options={"time_limit": float(time_limit), "mip_rel_gap": 0.0, "presolve": True})
    if result.status != 0 or result.x is None:
        return {"method": "SciPy milp / HiGHS exact MIS", "solver_version": scipy.__version__,
                "status": str(result.message), "certified": False, "alpha": None,
                "selected": [], "mip_gap": getattr(result, "mip_gap", None),
                "nodes": getattr(result, "mip_node_count", None)}
    selected = [i for i, value in enumerate(result.x) if value >= 0.5]
    check = verify_independent_set(adjacency, selected)
    gap = float(getattr(result, "mip_gap", 0.0))
    if not check["feasible"] or gap > 1e-12:
        raise AssertionError("HiGHS returned a non-feasible or uncertified MIS result")
    return {"method": "SciPy milp / HiGHS exact MIS", "solver_version": scipy.__version__,
            "status": "optimal", "certified": True, "alpha": check["size"],
            "selected": selected, "mip_gap": gap,
            "nodes": int(getattr(result, "mip_node_count", 0) or 0)}

def solve_exhaustive(adjacency, *, max_vertices: int = 24):
    n = validate_adjacency(adjacency)
    if n > max_vertices:
        raise ValueError(f"exhaustive oracle limited to {max_vertices} vertices")
    best = ()
    for bits in product((0, 1), repeat=n):
        selected = [i for i, bit in enumerate(bits) if bit]
        if len(selected) <= len(best):
            continue
        if verify_independent_set(adjacency, selected)["feasible"]:
            best = tuple(selected)
    return {"method": "independent exhaustive enumeration", "certified": True,
            "alpha": len(best), "selected": list(best), "states_examined": 1 << n}
