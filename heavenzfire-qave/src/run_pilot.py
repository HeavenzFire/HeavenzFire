"""Execute the fixed nine-instance P0 pilot; simulator output is never QPU evidence."""
from __future__ import annotations
import argparse, csv, json, sys, os, platform
from pathlib import Path
REPO_ROOT = Path(__file__).resolve().parents[2]
PACKAGE_ROOT = Path(__file__).resolve().parents[1]
SRC = Path(__file__).resolve().parent
sys.path.insert(0, str(SRC))
from gyroid_instances import generate_instance
from numpy_mis import solve_numpy
from exact_mis import solve_exact, solve_exhaustive
from qaoa_mis import solve_qaoa_simulator
from timing import timed
from verify import verify_independent_set, component_sizes
sys.path.insert(0, str(REPO_ROOT / 'UnifiedField' / 'QuantumLab'))
from quantum.bridge.api import health as quantum_backend_health
import numpy as np, scipy

SIZES = (8, 12, 16)
GRAPH_SEED_BASE = 20261226
OPTIMIZER_SEED_BASE = 20261227
VALIDATION_SEED_BASE = 20270000

def run(output_dir: Path):
    output_dir.mkdir(parents=True, exist_ok=True)
    rows, graph_records, optimizer_manifest, solver_records = [], [], [], []
    hardware_health = quantum_backend_health('hardware')
    hardware_state = hardware_health.get('backend', {})
    hardware_status = hardware_state.get('status', 'unknown')
    hardware_reason = hardware_state.get('reason', 'not supplied')
    instance_index = 0
    for n in SIZES:
        for k in range(3):
            graph_seed = GRAPH_SEED_BASE + 1000 * n + k
            instance, geometry_seconds = timed(generate_instance, n, graph_seed)
            graph_records.append(instance.as_dict())
            opt_seeds = [OPTIMIZER_SEED_BASE + instance_index * 3 + start for start in range(3)]
            validation_seed = VALIDATION_SEED_BASE + instance_index
            optimizer_manifest.append({"n": n, "k": k, "graph_seed": graph_seed,
                                       "optimizer_seeds": opt_seeds, "validation_seed": validation_seed})
            numpy_result, numpy_seconds = timed(solve_numpy, instance.adjacency, seed=graph_seed, restarts=128, time_limit=30.0)
            exact_result, exact_seconds = timed(solve_exact, instance.adjacency, time_limit=30.0)
            exhaustive_result, exhaustive_seconds = timed(solve_exhaustive, instance.adjacency, max_vertices=24)
            if not exact_result["certified"] or exact_result["alpha"] != exhaustive_result["alpha"]:
                raise RuntimeError(f"uncertified or cross-check mismatch for n={n}, k={k}")
            if not verify_independent_set(instance.adjacency, numpy_result["selected"])["feasible"]:
                raise RuntimeError("NumPy baseline produced an infeasible result")
            qaoa_result, qaoa_seconds = timed(solve_qaoa_simulator, instance.adjacency,
                optimizer_seeds=opt_seeds, validation_seed=validation_seed, shots=2048, max_evaluations=30)
            alpha = exact_result["alpha"]
            target = int(__import__("math").ceil(0.95 * alpha))
            components = component_sizes(instance.adjacency)
            target = int(__import__("math").ceil(0.95 * alpha))
            classical_candidates = []
            if numpy_result["size"] >= target:
                classical_candidates.append((numpy_seconds, "numpy"))
            if exact_result["certified"] and exact_result["alpha"] >= target:
                classical_candidates.append((exact_seconds, "highs_exact"))
            primary_classical_seconds, primary_classical_method = min(classical_candidates)
            rows.append({
                "n": n, "instance_index": k, "graph_seed": graph_seed,
                "eligible_points": instance.eligible_count, "edge_count": len(instance.edges),
                "component_sizes": json.dumps(components, separators=(",", ":")),
                "max_component_size": max(components),
                "isolated_vertices": sum(1 for size in components if size == 1),
                "geometry_generation_seconds": f"{geometry_seconds:.9f}",
                "adjacency_sha256": instance.graph_sha256, "alpha_exact": alpha,
                "exact_certified": exact_result["certified"],
                "numpy_mis_size": numpy_result["size"], "numpy_feasible": True,
                "numpy_qualifies": numpy_result["size"] >= target, "numpy_seconds": f"{numpy_seconds:.9f}",
                "primary_classical_method": primary_classical_method,
                "primary_classical_solver_seconds": f"{primary_classical_seconds:.9f}",
                "primary_classical_end_to_end_seconds": f"{geometry_seconds + primary_classical_seconds:.9f}",
                "highs_mis_size": exact_result["alpha"], "highs_certified": exact_result["certified"],
                "highs_seconds": f"{exact_seconds:.9f}", "exhaustive_seconds": f"{exhaustive_seconds:.9f}",
                "qaoa_expected_score": f"{qaoa_result['expected_score_exact']:.9f}",
                "qaoa_best_sample_score": f"{qaoa_result['best_validation_score']:.9f}",
                "qaoa_best_sample_feasible": qaoa_result["best_validation_feasible"],
                "qaoa_feasible_shot_fraction": f"{qaoa_result['feasible_shot_fraction']:.9f}",
                "qaoa_qualifies": qaoa_result["best_validation_feasible"] and len(qaoa_result["best_validation_selected"]) >= target,
                "qaoa_simulator_seconds": f"{qaoa_seconds:.9f}",
                "qaoa_simulator_end_to_end_seconds": f"{geometry_seconds + qaoa_seconds:.9f}",
                "quality_target_size": target, "hardware_status": hardware_status + "_not_executed",
                "quantum_advantage": "not_demonstrated"
            })
            solver_records.append({"n": n, "instance_index": k, "graph_seed": graph_seed,
                "adjacency_sha256": instance.graph_sha256, "geometry_generation_seconds": geometry_seconds,
                "numpy": numpy_result, "numpy_seconds": numpy_seconds,
                "highs_exact": exact_result, "highs_seconds": exact_seconds,
                "exhaustive_oracle": exhaustive_result, "exhaustive_seconds": exhaustive_seconds,
                "qaoa_simulator": qaoa_result, "qaoa_simulator_seconds": qaoa_seconds})
            instance_index += 1
    with (output_dir / "pilot.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader(); writer.writerows(rows)
    (output_dir / "instances.json").write_text(json.dumps(graph_records, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    (output_dir / "seed_manifest.json").write_text(json.dumps(optimizer_manifest, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    summary = {"schema": "heavenzfire.qave.gmis-pilot-results.v1", "status": "pilot_executed_simulator_only",
               "instances": len(rows), "hardware_health": hardware_health, "hardware_reason": hardware_reason,
               "environment": {"python": sys.version, "platform": platform.platform(),
                               "cpu_count": os.cpu_count(), "numpy": np.__version__, "scipy": scipy.__version__},
               "all_exact_optima_certified": all(r["exact_certified"] for r in rows),
               "all_numpy_solutions_feasible": all(r["numpy_feasible"] for r in rows),
               "qpu_executions": 0, "quantum_advantage": "not_demonstrated",
               "seed_manifest": optimizer_manifest, "solver_records": solver_records, "rows": rows}
    (output_dir / "pilot_summary.json").write_text(json.dumps(summary, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    print("HF_QAVE_PILOT_SUMMARY=" + json.dumps(summary, sort_keys=True))
    print("HF_QAVE_PILOT_CSV_BEGIN")
    print((output_dir / "pilot.csv").read_text(encoding="utf-8"), end="")
    print("HF_QAVE_PILOT_CSV_END")
    return summary

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output-dir", type=Path, default=PACKAGE_ROOT / "results")
    args = parser.parse_args()
    run(args.output_dir)
