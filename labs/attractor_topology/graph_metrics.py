"""Directed-graph retention metrics and null controls for attractor emulation."""
from __future__ import annotations
import argparse, json
from collections import Counter
from pathlib import Path
from typing import Iterable
Edge = tuple[int, int]

def normalize_edges(edges: Iterable[Iterable[int]]) -> set[Edge]:
    result = {(int(u), int(v)) for u, v in edges}
    if any(u < 0 or v < 0 for u, v in result): raise ValueError("node IDs must be nonnegative")
    return result

def strongly_connected_components(nodes: Iterable[int], edges: set[Edge]) -> list[tuple[int, ...]]:
    """Iterative Kosaraju SCCs; safe for the preregistered 1024-state scale."""
    adjacency = {n: [] for n in nodes}
    reverse = {n: [] for n in adjacency}
    for u, v in edges:
        adjacency.setdefault(u, []).append(v); adjacency.setdefault(v, [])
        reverse.setdefault(v, []).append(u); reverse.setdefault(u, [])
    for row in adjacency.values(): row.sort()
    for row in reverse.values(): row.sort()
    visited = set(); order = []
    for start in sorted(adjacency):
        if start in visited: continue
        visited.add(start); stack = [(start, False)]
        while stack:
            node, exiting = stack.pop()
            if exiting:
                order.append(node)
                continue
            stack.append((node, True))
            for nxt in reversed(adjacency[node]):
                if nxt not in visited:
                    visited.add(nxt); stack.append((nxt, False))
    visited.clear(); components = []
    for start in reversed(order):
        if start in visited: continue
        component = []; stack = [start]; visited.add(start)
        while stack:
            node = stack.pop(); component.append(node)
            for nxt in reverse[node]:
                if nxt not in visited:
                    visited.add(nxt); stack.append(nxt)
        components.append(tuple(sorted(component)))
    return sorted(components)

def recurrent_components(nodes: Iterable[int], edges: set[Edge]) -> list[tuple[int, ...]]:
    return [c for c in strongly_connected_components(nodes, edges) if len(c) > 1 or (c[0], c[0]) in edges]

def recurrent_edges(nodes: Iterable[int], edges: set[Edge]) -> set[Edge]:
    result = set()
    for comp in recurrent_components(nodes, edges):
        members = set(comp); result.update((u, v) for u, v in edges if u in members and v in members)
    return result

def canonical_cycle(cycle: tuple[int, ...]) -> tuple[int, ...]:
    return min(cycle[i:] + cycle[:i] for i in range(len(cycle)))

def simple_cycles(edges: set[Edge], min_length: int = 2, max_length: int = 8, cap: int = 100_000) -> set[tuple[int, ...]]:
    if min_length < 1 or max_length < min_length or cap < 1: raise ValueError("invalid cycle bounds")
    adjacency = {}; nodes = set()
    for u, v in edges: nodes.update((u, v)); adjacency.setdefault(u, []).append(v)
    for row in adjacency.values(): row.sort()
    found = set()
    for start in sorted(nodes):
        path = [start]; used = {start}
        def walk(current):
            if len(found) >= cap: raise RuntimeError(f"cycle cap {cap} exceeded")
            for nxt in adjacency.get(current, []):
                if nxt == start and len(path) >= min_length: found.add(canonical_cycle(tuple(path)))
                elif nxt > start and nxt not in used and len(path) < max_length:
                    used.add(nxt); path.append(nxt); walk(nxt); path.pop(); used.remove(nxt)
        walk(start)
    return found

def retention_metrics(nodes: Iterable[int], baseline_edges: Iterable[Iterable[int]], recovered_edges: Iterable[Iterable[int]], cycle_min: int = 2, cycle_max: int = 8) -> dict:
    node_set = set(map(int, nodes)); base = normalize_edges(baseline_edges); recovered = normalize_edges(recovered_edges)
    if not base: raise ValueError("baseline graph must contain at least one edge")
    base_rec = recurrent_edges(node_set, base); recovered_rec = recurrent_edges(node_set, recovered)
    base_cycles = simple_cycles(base, cycle_min, cycle_max); recovered_cycles = simple_cycles(recovered, cycle_min, cycle_max)
    return {
        "node_count": len(node_set), "baseline_edge_count": len(base), "recovered_edge_count": len(recovered),
        "baseline_density": len(base) / max(1, len(node_set) * (len(node_set)-1)),
        "baseline_recurrent_component_count": len(recurrent_components(node_set, base)),
        "baseline_recurrent_edge_count": len(base_rec), "recovered_recurrent_edge_count": len(recovered_rec),
        "baseline_cycle_count": len(base_cycles), "recovered_cycle_count": len(recovered_cycles),
        "attractor_topology_retention": len(base_rec & recovered_rec) / len(base_rec) if base_rec else None,
        "cycle_retention": len(base_cycles & recovered_cycles) / len(base_cycles) if base_cycles else None,
        "cycle_length_histogram_baseline": dict(sorted(Counter(map(len, base_cycles)).items())),
        "cycle_length_histogram_recovered": dict(sorted(Counter(map(len, recovered_cycles)).items())),
    }

def build_transition_counts(state_sequence: Iterable[int]) -> dict[Edge, int]:
    """Count consecutive directed state transitions from a discrete state trace."""
    states = [int(state) for state in state_sequence]
    counts: Counter[Edge] = Counter(zip(states, states[1:]))
    return dict(counts)

def markov_transition_probabilities(state_sequence: Iterable[int], state_space: Iterable[int],
                                      alpha: float = 0.0) -> dict[Edge, float]:
    """Classical MLE or symmetric-Dirichlet-smoothed Markov transition baseline."""
    import math
    if alpha < 0 or not math.isfinite(alpha): raise ValueError("alpha must be finite and >= 0")
    states = sorted(set(int(s) for s in state_space))
    if not states: raise ValueError("state_space must not be empty")
    counts = build_transition_counts(state_sequence)
    if any(u not in states or v not in states for u, v in counts):
        raise ValueError("observed state outside frozen state_space")
    outgoing = Counter()
    for (source, _), count in counts.items(): outgoing[source] += count
    probabilities = {}
    for source in states:
        denominator = outgoing[source] + alpha * len(states)
        if denominator == 0: continue
        targets = states if alpha > 0 else sorted(v for (u, v) in counts if u == source)
        for target in targets:
            numerator = counts.get((source, target), 0) + alpha
            if numerator > 0: probabilities[(source, target)] = numerator / denominator
    return probabilities

def full_transition_edges(weighted_edges: dict[Edge, int], min_count: int = 2) -> set[Edge]:
    """Full representation: every observed transition meeting the frozen count floor."""
    if min_count < 1: raise ValueError("min_count must be >= 1")
    return {edge for edge, count in weighted_edges.items() if int(count) >= min_count}

def sparse_top_k_edges(weighted_edges: dict[Edge, int], k: int) -> set[Edge]:
    """Per-source top-k transitions; ties break by destination node ID."""
    if k < 1: raise ValueError("k must be >= 1")
    outgoing: dict[int, list[tuple[int, int]]] = {}
    for (source, target), count in weighted_edges.items():
        outgoing.setdefault(int(source), []).append((int(target), int(count)))
    chosen = set()
    for source, rows in outgoing.items():
        for target, _ in sorted(rows, key=lambda row: (-row[1], row[0]))[:k]:
            chosen.add((source, target))
    return chosen

def degree_signature(nodes: Iterable[int], edges: set[Edge]) -> tuple[tuple[int, int, int], ...]:
    indeg = Counter(v for _, v in edges); outdeg = Counter(u for u, _ in edges)
    return tuple((n, indeg[n], outdeg[n]) for n in sorted(set(nodes)))

def degree_preserving_rewire(nodes: Iterable[int], edges: Iterable[Iterable[int]], swaps: int, seed: int) -> set[Edge]:
    """Directed double-edge swaps; preserves each node's in/out degree."""
    import random
    rng = random.Random(seed); node_set = set(nodes); current = normalize_edges(edges)
    original_sig = degree_signature(node_set, current)
    if swaps < 0: raise ValueError("swaps must be nonnegative")
    ordered = sorted(current); attempts = max(100, swaps * 30); done = 0
    for _ in range(attempts):
        if done >= swaps or len(ordered) < 2: break
        i, j = rng.sample(range(len(ordered)), 2); a, b = ordered[i]; c, d = ordered[j]
        if a == c or b == d or a == d or c == b: continue
        e1, e2 = (a, d), (c, b)
        if e1 == e2 or e1 in current or e2 in current: continue
        current.remove((a,b)); current.remove((c,d)); current.add(e1); current.add(e2)
        ordered = sorted(current); done += 1
    if degree_signature(node_set, current) != original_sig: raise AssertionError("degree sequence changed")
    return current

def weighted_degree_preserving_rewire(nodes: Iterable[int], weighted_edges: dict[Edge, float],
                                          swaps: int, seed: int) -> dict[Edge, float]:
    """Directed double-edge swaps preserving in/out degrees and exact weight multiset."""
    import random
    rng = random.Random(seed); current = dict(weighted_edges)
    original_signature = degree_signature(nodes, set(current))
    original_weights = sorted(float(v) for v in current.values())
    if swaps < 0: raise ValueError("swaps must be nonnegative")
    ordered = sorted(current); done = 0
    for _ in range(max(100, swaps * 30)):
        if done >= swaps or len(ordered) < 2: break
        i, j = rng.sample(range(len(ordered)), 2); a, b = ordered[i]; c, d = ordered[j]
        if a == c or b == d or a == d or c == b: continue
        e1, e2 = (a, d), (c, b)
        if e1 == e2 or e1 in current or e2 in current: continue
        w1, w2 = current.pop((a, b)), current.pop((c, d))
        current[e1], current[e2] = w1, w2
        ordered = sorted(current); done += 1
    if degree_signature(nodes, set(current)) != original_signature:
        raise AssertionError("weighted rewire changed degree sequence")
    if sorted(float(v) for v in current.values()) != original_weights:
        raise AssertionError("weighted rewire changed weight multiset")
    return current

def weighted_edge_shuffle(nodes: Iterable[int], weighted_edges: dict[Edge, float],
                          seed: int) -> dict[Edge, float]:
    """Randomize endpoints while preserving edge count and exact weight multiset."""
    import random
    node_list = sorted(set(nodes)); possible = [(u, v) for u in node_list for v in node_list if u != v]
    if len(weighted_edges) > len(possible): raise ValueError("more edges than admissible pairs")
    rng = random.Random(seed); selected = rng.sample(possible, len(weighted_edges))
    weights = [float(v) for v in weighted_edges.values()]; rng.shuffle(weights)
    return dict(zip(selected, weights))

def cycle_length_histogram(edges: set[Edge], max_length: int = 8) -> dict[int, int]:
    return dict(sorted(Counter(map(len, simple_cycles(edges, 2, max_length))).items()))

def adjacency_spectrum_eigenvalues(nodes: Iterable[int], edges: set[Edge],
                                         weights: dict[Edge, float] | None = None) -> object | None:
    """Return sorted adjacency eigenvalues; returns NULL if NumPy is unavailable."""

    try:
        import numpy as np
    except ImportError:
        return None
    node_list = sorted(set(nodes)); index = {node: i for i, node in enumerate(node_list)}
    matrix = np.zeros((len(node_list), len(node_list)), dtype=float)
    for edge in edges:
        matrix[index[edge[0]], index[edge[1]]] = float(weights[edge]) if weights is not None else 1.0
    eigenvalues = np.sort_complex(np.linalg.eigvals(matrix))
    return eigenvalues

def audit_control_match(nodes: Iterable[int], reference_edges: Iterable[Iterable[int]],
                        control_edges: Iterable[Iterable[int]], require_degree: bool = True,
                        require_cycle_histogram: bool = True, cycle_max: int = 8,
                        reference_weights: dict[Edge, float] | None = None,
                        control_weights: dict[Edge, float] | None = None,
                        require_weight_distribution: bool = False,
                        require_spectrum: bool = False, spectrum_rtol: float = 1e-3) -> dict:
    """Audit edge, degree, cycle, optional weight-marginal and optional spectrum matches."""
    import math
    node_set = set(nodes); reference = normalize_edges(reference_edges); control = normalize_edges(control_edges)
    edge_match = len(reference) == len(control)
    degree_match = degree_signature(node_set, reference) == degree_signature(node_set, control)
    cycle_match = cycle_length_histogram(reference, cycle_max) == cycle_length_histogram(control, cycle_max)
    weight_match = None
    if reference_weights is not None and control_weights is not None:
        a = sorted(float(v) for v in reference_weights.values())
        b = sorted(float(v) for v in control_weights.values())
        weight_match = len(a) == len(b) and all(math.isclose(x, y, rel_tol=1e-12, abs_tol=1e-15) for x, y in zip(a, b))
    spectrum_distance = None
    if require_spectrum:
        ref_spectrum = adjacency_spectrum_eigenvalues(node_set, reference, reference_weights)
        ctl_spectrum = adjacency_spectrum_eigenvalues(node_set, control, control_weights)
        if ref_spectrum is not None and ctl_spectrum is not None and len(ref_spectrum) == len(ctl_spectrum):
            import numpy as np
            scale = max(1.0, float(np.max(np.abs(ref_spectrum))) if len(ref_spectrum) else 1.0)
            spectrum_distance = float(np.max(np.abs(ref_spectrum - ctl_spectrum)) / scale) if len(ref_spectrum) else 0.0
    required = [edge_match]
    if require_degree: required.append(degree_match)
    if require_cycle_histogram: required.append(cycle_match)
    if require_weight_distribution: required.append(weight_match is True)
    if require_spectrum: required.append(spectrum_distance is not None and spectrum_distance <= spectrum_rtol)
    return {
        "edge_count_match": edge_match,
        "degree_sequence_match": degree_match,
        "cycle_length_histogram_match": cycle_match,
        "weight_distribution_match": weight_match,
        "adjacency_spectrum_relative_distance": spectrum_distance,
        "adjacency_spectrum_match": (spectrum_distance <= spectrum_rtol) if spectrum_distance is not None else None,
        "matched_for_requested_structural_constraints": all(required),
        "unavailable_checks": [name for name, value in (("weight_distribution", weight_match), ("adjacency_spectrum", spectrum_distance)) if value is None],
    }

def edge_shuffle(nodes: Iterable[int], edges: Iterable[Iterable[int]], seed: int) -> set[Edge]:
    """Uniform edge-count-preserving sample over admissible non-self directed pairs."""
    import random
    node_list = sorted(set(nodes)); base = normalize_edges(edges)
    possible = [(u,v) for u in node_list for v in node_list if u != v]
    if len(base) > len(possible): raise ValueError("more edges than admissible pairs")
    return set(random.Random(seed).sample(possible, len(base)))

def label_shuffle(nodes: Iterable[int], edges: Iterable[Iterable[int]], seed: int) -> set[Edge]:
    """Permute node labels; preserves unlabeled topology and all graph invariants."""
    import random
    ordered = sorted(set(nodes)); permuted = ordered[:]; random.Random(seed).shuffle(permuted)
    mapping = dict(zip(ordered, permuted))
    return {(mapping[u], mapping[v]) for u, v in normalize_edges(edges)}

def rotate_phases(phases: dict[str, float], radians: float) -> dict[str, float]:
    """Common phase rotation; preserves all relative phase differences."""
    import math
    return {key: (value + radians) % (2.0 * math.pi) for key, value in phases.items()}

def random_phase_permutation(phases: dict[str, float], seed: int) -> dict[str, float]:
    """Permute phase values among edge keys; preserves exact phase marginal."""
    import random
    keys = sorted(phases); values = [phases[k] for k in keys]; random.Random(seed).shuffle(values)
    return dict(zip(keys, values))

def load_graph(path: str):
    payload = json.loads(Path(path).read_text(encoding="utf-8"))
    return [int(n) for n in payload["nodes"]], [(int(u), int(v)) for u, v in payload["edges"]]

def main():
    parser = argparse.ArgumentParser(description=__doc__); parser.add_argument("baseline"); parser.add_argument("recovered"); parser.add_argument("--cycle-max", type=int, default=8); args = parser.parse_args()
    nodes, base = load_graph(args.baseline); rec_nodes, recovered = load_graph(args.recovered)
    if set(nodes) != set(rec_nodes): raise SystemExit("node sets differ; refusing comparison")
    print(json.dumps(retention_metrics(nodes, base, recovered, 2, args.cycle_max), indent=2))
if __name__ == "__main__": main()
