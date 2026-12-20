"""Preregistered optimization benchmark: classical baselines vs classical QI emulation.

No quantum device, qubits, quantum circuit, or physical annealer is used.
"""
from __future__ import annotations
from dataclasses import dataclass
import math, random, time
from typing import Dict, Tuple

Qubo = Dict[Tuple[int, int], float]

@dataclass(frozen=True)
class Instance:
    name: str
    domain: str
    variables: int
    qubo: Qubo
    provenance: str
    empirical_status: str = "synthetic benchmark instance; not customer or production data"

def energy(q: Qubo, bits: tuple[int, ...]) -> float:
    if any(bit not in (0, 1) for bit in bits):
        raise ValueError("state must be binary")
    return sum(weight * bits[i] * bits[j] for (i, j), weight in q.items())

def add(q: Qubo, i: int, j: int, value: float) -> None:
    key = (min(i, j), max(i, j))
    q[key] = q.get(key, 0.0) + float(value)

def square_linear(q: Qubo, coeffs: dict[int, float], constant: float, weight: float) -> None:
    """Add weight*(constant + sum(coeff_i*x_i))**2 for binary x."""
    for i, ci in coeffs.items():
        add(q, i, i, weight * (ci * ci + 2 * constant * ci))
    for i, ci in coeffs.items():
        for j, cj in coeffs.items():
            if i < j:
                add(q, i, j, 2 * weight * ci * cj)
    # constant term is irrelevant to argmin and deliberately omitted.

def benchmark_instances() -> tuple[Instance, ...]:
    # Council consensus: binary position per delegate; disagreement penalties.
    council: Qubo = {}
    preferences = (-1.0, -0.8, -0.7, 0.6, 0.8, 0.9, -0.2, 0.3)
    for i, p in enumerate(preferences):
        add(council, i, i, p)
    for i in range(8):
        for j in range(i + 1, 8):
            add(council, i, j, 0.18 if (i + j) % 3 else 0.32)
    # Ledger recovery: select exactly two of six candidate records; penalize conflicts.
    ledger: Qubo = {}
    costs = (0.9, 0.2, 0.6, 0.3, 1.1, 0.4)
    for i, cost in enumerate(costs):
        add(ledger, i, i, cost)
    square_linear(ledger, {i: 1.0 for i in range(6)}, -2.0, 2.5)
    for i, j in ((0, 1), (2, 3), (4, 5), (0, 4)):
        add(ledger, i, j, 3.0)
    # PBPK parameter search: 3 binary-coded parameters fit a synthetic scalar response.
    pbpk: Qubo = {}
    coeff = {0: 0.7, 1: 1.4, 2: 2.1}
    square_linear(pbpk, coeff, -2.6, 1.0)
    for i, c in coeff.items():
        add(pbpk, i, i, 0.025 * (i + 1) * c)
    # Topology mapping: 3x3 assignment; one selected destination per source and vice versa.
    topology: Qubo = {}
    def v(source: int, destination: int) -> int:
        return source * 3 + destination
    for source in range(3):
        square_linear(topology, {v(source, d): 1.0 for d in range(3)}, -1.0, 4.0)
    for destination in range(3):
        square_linear(topology, {v(s, destination): 1.0 for s in range(3)}, -1.0, 4.0)
    mapping_cost = ((0.0, 1.0, 2.0), (1.5, 0.0, 0.8), (0.7, 1.8, 0.0))
    for s in range(3):
        for d in range(3):
            add(topology, v(s, d), v(s, d), mapping_cost[s][d])
    return (
        Instance("council-consensus-8", "council consensus", 8, council, "synthetic weighted delegate preferences and pairwise disagreement penalties"),
        Instance("ledger-recovery-6", "ledger recovery", 6, ledger, "synthetic record costs, exact-cardinality penalty, and conflict constraints"),
        Instance("pbpk-parameter-fit-3", "PBPK parameter search", 3, pbpk, "synthetic scalar response fit; not a physiological PBPK model"),
        Instance("topology-assignment-3x3", "topology mapping", 9, topology, "synthetic 3x3 one-to-one assignment with mapping costs"),
    )

def exhaustive_oracle(instance: Instance) -> dict:
    best_state = None
    best_energy = math.inf
    evaluations = 0
    for mask in range(1 << instance.variables):
        state = tuple((mask >> i) & 1 for i in range(instance.variables))
        value = energy(instance.qubo, state)
        evaluations += 1
        if value < best_energy:
            best_state, best_energy = state, value
    return {"state": best_state, "energy": best_energy, "evaluations": evaluations,
            "method": "exact exhaustive classical oracle"}

def classical_local_search(instance: Instance, *, seed: int, budget: int) -> dict:
    rng = random.Random(seed)
    state = [rng.randrange(2) for _ in range(instance.variables)]
    current = energy(instance.qubo, tuple(state))
    best_state, best = tuple(state), current
    evaluations = 1
    while evaluations < budget:
        candidate = state.copy()
        bit = rng.randrange(instance.variables)
        candidate[bit] ^= 1
        value = energy(instance.qubo, tuple(candidate))
        evaluations += 1
        if value < current:
            state, current = candidate, value
        if value < best:
            best_state, best = tuple(candidate), value
    return {"state": best_state, "energy": best, "evaluations": evaluations,
            "method": "classical randomized single-bit descent"}

def quantum_inspired_annealing_emulation(instance: Instance, *, seed: int, budget: int,
                                         replicas: int = 4, temperature_start: float = 3.0,
                                         temperature_end: float = 0.05) -> dict:
    """Classical simulated-annealing replica ensemble; quantum-inspired label only."""
    if replicas < 1 or budget < replicas or temperature_start <= 0 or temperature_end <= 0:
        raise ValueError("invalid annealing parameters")
    rng = random.Random(seed)
    states = [[rng.randrange(2) for _ in range(instance.variables)] for _ in range(replicas)]
    values = [energy(instance.qubo, tuple(s)) for s in states]
    evaluations = replicas
    best_index = min(range(replicas), key=lambda k: values[k])
    best_state, best = tuple(states[best_index]), values[best_index]
    while evaluations < budget:
        k = evaluations % replicas
        progress = evaluations / max(1, budget - 1)
        temp = temperature_start * (temperature_end / temperature_start) ** progress
        candidate = states[k].copy()
        bit = rng.randrange(instance.variables)
        candidate[bit] ^= 1
        value = energy(instance.qubo, tuple(candidate))
        evaluations += 1
        delta = value - values[k]
        if delta <= 0 or rng.random() < math.exp(-delta / temp):
            states[k], values[k] = candidate, value
        if value < best:
            best_state, best = tuple(candidate), value
    return {"state": best_state, "energy": best, "evaluations": evaluations,
            "method": "quantum-inspired simulated-annealing emulation (classical)",
            "parameters": {"replicas": replicas, "temperature_start": temperature_start,
                           "temperature_end": temperature_end, "seed": seed}}

def run_comparison(*, seed: int = 20261219, budget: int = 4096) -> list[dict]:
    rows = []
    for index, instance in enumerate(benchmark_instances()):
        started = time.perf_counter()
        classical = classical_local_search(instance, seed=seed + index, budget=budget)
        classical_seconds = time.perf_counter() - started
        started = time.perf_counter()
        emulated = quantum_inspired_annealing_emulation(instance, seed=seed + index, budget=budget)
        emulated_seconds = time.perf_counter() - started
        oracle = exhaustive_oracle(instance)
        rows.append({
            "instance": instance.name, "domain": instance.domain,
            "variables": instance.variables, "qubo_terms": len(instance.qubo),
            "seed": seed + index, "evaluation_budget_each": budget,
            "classical": {**classical, "wall_seconds": classical_seconds},
            "quantum_inspired_emulation": {**emulated, "wall_seconds": emulated_seconds},
            "exact_oracle": oracle,
            "emulation_gap_to_oracle": emulated["energy"] - oracle["energy"],
            "classical_gap_to_oracle": classical["energy"] - oracle["energy"],
            "quantum_advantage_claim": False,
            "empirical_status": instance.empirical_status
        })
    return rows
