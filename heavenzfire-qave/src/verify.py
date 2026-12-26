"""Independent feasibility and objective checks for MIS solutions."""
from __future__ import annotations

def validate_adjacency(adjacency):
    n = len(adjacency)
    if n < 1 or any(len(row) != n for row in adjacency):
        raise ValueError("adjacency must be a non-empty square matrix")
    for i in range(n):
        if adjacency[i][i] != 0:
            raise ValueError("adjacency diagonal must be zero")
        for j in range(n):
            if adjacency[i][j] not in (0, 1, False, True):
                raise ValueError("adjacency values must be binary")
            if adjacency[i][j] != adjacency[j][i]:
                raise ValueError("adjacency must be symmetric")
    return n

def verify_independent_set(adjacency, selected):
    n = validate_adjacency(adjacency)
    chosen = tuple(int(v) for v in selected)
    if len(set(chosen)) != len(chosen) or any(v < 0 or v >= n for v in chosen):
        return {"feasible": False, "size": 0, "conflicts": []}
    conflicts = [(i, j) for pos, i in enumerate(chosen) for j in chosen[pos + 1:]
                 if adjacency[i][j]]
    return {"feasible": not conflicts, "size": len(chosen), "conflicts": conflicts}

def mis_penalty_score(adjacency, bits):
    n = validate_adjacency(adjacency)
    if len(bits) != n or any(type(v) not in (int, bool) or int(v) not in (0, 1) for v in bits):
        raise ValueError("bits must be a binary vector matching graph size")
    selected = [i for i, bit in enumerate(bits) if bit]
    edge_conflicts = sum(adjacency[i][j] for pos, i in enumerate(selected) for j in selected[pos + 1:])
    return len(selected) - 2 * edge_conflicts

def component_sizes(adjacency):
    n = validate_adjacency(adjacency)
    unseen = set(range(n))
    sizes = []
    while unseen:
        root = min(unseen)
        unseen.remove(root)
        stack = [root]
        size = 0
        while stack:
            vertex = stack.pop()
            size += 1
            neighbors = [other for other in tuple(unseen) if adjacency[vertex][other]]
            for other in neighbors:
                unseen.remove(other)
                stack.append(other)
        sizes.append(size)
    return sorted(sizes, reverse=True)
