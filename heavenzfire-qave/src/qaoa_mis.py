"""p=1 QAOA MIS classical statevector emulator; never a hardware backend."""
from __future__ import annotations
import math, sys
from pathlib import Path
import numpy as np
from scipy.optimize import minimize
from verify import validate_adjacency, verify_independent_set
# Resolve the existing QuantumLab package from the repository root when this file is run as a script.
QUANTUMLAB = Path(__file__).resolve().parents[2] / 'UnifiedField' / 'QuantumLab'
sys.path.insert(0, str(QUANTUMLAB))
from quantum.research.w7_3_hybrid.hybrid import _apply_rx

def _cost_vector(adjacency):
    n = validate_adjacency(adjacency)
    states = np.arange(1 << n, dtype=np.uint64)
    bits = [((states >> i) & 1).astype(np.float64) for i in range(n)]
    costs = np.zeros(1 << n, dtype=np.float64)
    for b in bits:
        costs += b
    for i in range(n):
        for j in range(i + 1, n):
            if adjacency[i][j]:
                costs -= 2.0 * bits[i] * bits[j]
    return costs

def statevector(adjacency, gamma: float, beta: float):
    n = validate_adjacency(adjacency)
    if n > 20:
        raise ValueError("classical statevector emulator is limited to 20 qubits")
    if not math.isfinite(gamma) or not math.isfinite(beta):
        raise ValueError("QAOA parameters must be finite")
    costs = _cost_vector(adjacency)
    state = np.full(1 << n, 1 / math.sqrt(1 << n), dtype=np.complex128)
    state *= np.exp(-1j * gamma * costs)
    for qubit in range(n):
        _apply_rx(state, qubit, 2.0 * beta)
    norm = float(np.vdot(state, state).real)
    if not math.isclose(norm, 1.0, rel_tol=1e-10, abs_tol=1e-10):
        raise AssertionError("QAOA statevector lost normalization")
    probabilities = np.abs(state) ** 2
    probabilities /= probabilities.sum()
    return state, probabilities, costs

def solve_qaoa_simulator(adjacency, *, optimizer_seeds, validation_seed: int,
                         shots: int = 2048, max_evaluations: int = 30):
    n = validate_adjacency(adjacency)
    if n > 20:
        raise ValueError("classical statevector emulator is limited to 20 qubits")
    if len(optimizer_seeds) != 3 or any(type(s) is not int for s in optimizer_seeds):
        raise ValueError("exactly three integer optimizer seeds are required")
    if type(shots) is not int or not 1 <= shots <= 1_000_000:
        raise ValueError("shots must be in [1,1000000]")
    if type(max_evaluations) is not int or not 1 <= max_evaluations <= 30:
        raise ValueError("max_evaluations must be in [1,30]")
    best_score = -math.inf
    best_params = None
    total_evaluations = 0
    start_records = []
    raw_optimizer_measurements = []
    for seed in optimizer_seeds:
        rng = np.random.default_rng(seed)
        params0 = np.array([rng.uniform(0.0, 2 * math.pi), rng.uniform(0.0, math.pi)])
        shot_rng = np.random.default_rng(seed + 1_000_000)
        local_best = -math.inf
        local_params = params0.copy()
        calls = 0
        def objective(params):
            nonlocal local_best, local_params, calls
            _, probs, costs = statevector(adjacency, float(params[0]), float(params[1]))
            samples = shot_rng.choice(len(probs), size=shots, p=probs)
            score = float(np.mean(costs[samples]))
            calls += 1
            raw_optimizer_measurements.append({"optimizer_seed": seed, "evaluation": calls,
                "parameters": [float(params[0]), float(params[1])], "shots": shots,
                "sampled_basis_states": [int(value) for value in samples], "mean_penalty_score": score})
            if score > local_best:
                local_best, local_params = score, np.asarray(params, dtype=float).copy()
            return -score
        result = minimize(objective, params0, method="COBYLA",
                          bounds=[(0.0, 2 * math.pi), (0.0, math.pi)],
                          options={"maxiter": max_evaluations, "rhobeg": 0.5, "tol": 1e-4})
        total_evaluations += calls
        start_records.append({"seed": seed, "evaluations": calls,
                              "best_sampled_mean_score": local_best,
                              "best_sampled_parameters": [float(local_params[0]), float(local_params[1])],
                              "optimizer_reported_parameters": [float(v) for v in result.x],
                              "optimizer_reported_objective": float(result.fun),
                              "optimizer_success": bool(result.success),
                              "optimizer_message": str(result.message)})
        if local_best > best_score:
            best_score, best_params = local_best, local_params
    _, probabilities, costs = statevector(adjacency, float(best_params[0]), float(best_params[1]))
    exact_expected_score = float(np.dot(probabilities, costs))
    validation_rng = np.random.default_rng(validation_seed)
    samples = validation_rng.choice(len(probabilities), size=shots, p=probabilities)
    sampled_bits = [tuple((int(index) >> bit) & 1 for bit in range(n)) for index in samples]
    scored = []
    for index, bits in zip(samples, sampled_bits):
        selected_for_sample = [i for i, bit in enumerate(bits) if bit]
        check = verify_independent_set(adjacency, selected_for_sample)
        if check["feasible"]:
            scored.append((len(selected_for_sample), float(costs[int(index)]), selected_for_sample, int(index)))
    observed_best_score = float(np.max(costs[samples]))
    if scored:
        best_size, best_measured_score, selected, _ = max(scored, key=lambda row: (row[0], row[1]))
        feasibility = verify_independent_set(adjacency, selected)
    else:
        best_size, best_measured_score, selected = 0, observed_best_score, []
        feasibility = {"feasible": False, "size": 0, "conflicts": []}
    feasible_count = sum(1 for bits in sampled_bits
                         if verify_independent_set(adjacency, [i for i, bit in enumerate(bits) if bit])["feasible"])
    return {"method": "p=1 QAOA exact NumPy statevector + shot sampling (classical emulator)",
            "execution_mode": "numpy_statevector_emulation", "physical_qubits": False,
            "parameters": [float(best_params[0]), float(best_params[1])],
            "expected_score_exact": exact_expected_score,
            "optimizer_starts": start_records, "objective_evaluations": total_evaluations,
            "shots_per_evaluation": shots, "validation_shots": shots,
            "validation_seed": validation_seed,
            "measurement_bit_order": "basis_state_bit_i_is_vertex_i",
            "raw_optimizer_measurements": raw_optimizer_measurements,
            "raw_validation_samples": [int(value) for value in samples],
            "best_validation_score": best_measured_score,
            "best_validation_observed_score": observed_best_score,
            "best_validation_size": best_size,
            "best_validation_selected": selected,
            "best_validation_feasible": feasibility["feasible"],
            "feasible_shot_fraction": feasible_count / shots,
            "mean_validation_score": float(np.mean(costs[samples]))}
