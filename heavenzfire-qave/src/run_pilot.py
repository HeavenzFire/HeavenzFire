"""Execute the fixed nine-instance P0 pilot; simulator output is never QPU evidence."""
from __future__ import annotations
import argparse, csv, gzip, hashlib, json, os, platform, sys
from datetime import datetime, timezone
from pathlib import Path
import numpy as np
import scipy

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = Path(__file__).resolve().parents[2]
SRC = Path(__file__).resolve().parent
sys.path.insert(0, str(SRC))
sys.path.insert(0, str(REPO_ROOT))
from gyroid_instances import generate_instance
from numpy_mis import solve_numpy
from exact_mis import solve_exact, solve_exhaustive
from qaoa_mis import solve_qaoa_simulator
from timing import timed
from verify import verify_independent_set

SIZES = (8, 12, 16)
GRAPH_SEED_BASE = 20261226
OPTIMIZER_SEED_BASE = 20261227
VALIDATION_SEED_BASE = 20270000

def run(output_dir: Path):
    output_dir.mkdir(parents=True, exist_ok=True)
    rows, graph_records, optimizer_manifest, raw_qaoa_records, classical_records = [], [], [], [], []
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
            numpy_result, numpy_seconds = timed(solve_numpy, instance.adjacency, seed=graph_seed, restarts=128)
            exact_result, exact_seconds = timed(solve_exact, instance.adjacency, time_limit=30.0)
            exhaustive_result, exhaustive_seconds = timed(solve_exhaustive, instance.adjacency, max_vertices=24)
            highs_consistent = bool(exact_result["certified"] and exact_result["alpha"] == exhaustive_result["alpha"])
            alpha = exhaustive_result["alpha"]
            if not verify_independent_set(instance.adjacency, numpy_result["selected"])["feasible"]:
                raise RuntimeError("NumPy baseline produced an infeasible result")
            qaoa_error = None
            try:
                qaoa_result, qaoa_seconds = timed(solve_qaoa_simulator, instance.adjacency,
                    optimizer_seeds=opt_seeds, validation_seed=validation_seed, shots=2048, max_evaluations=30)
            except Exception as exc:
                qaoa_result, qaoa_seconds = None, None
                qaoa_error = {"type": type(exc).__name__, "message": str(exc)[:300]}
            target = int(__import__("math").ceil(0.95 * alpha))
            qaoa_size = len(qaoa_result["best_validation_selected"]) if qaoa_result else 0
            qaoa_qualifies = bool(qaoa_result and qaoa_result["best_validation_feasible"] and qaoa_size >= target)
            numpy_qualifies = numpy_result["size"] >= target
            classical_times = []
            classical_methods = []
            if highs_consistent:
                classical_times.append(exact_seconds); classical_methods.append(("highs_milp", exact_seconds))
            if numpy_qualifies:
                classical_times.append(numpy_seconds); classical_methods.append(("numpy_heuristic", numpy_seconds))
            classical_times.append(exhaustive_seconds); classical_methods.append(("exhaustive_oracle", exhaustive_seconds))
            fastest_method, fastest_classical = min(classical_methods, key=lambda item: item[1])
            raw_qaoa_records.append({"instance_index": instance_index, "n": n, "graph_seed": graph_seed,
                "adjacency_sha256": instance.graph_sha256, "error": qaoa_error,
                "optimizer_starts": qaoa_result["optimizer_starts"] if qaoa_result else [],
                "optimizer_measurements": qaoa_result["raw_optimizer_measurements"] if qaoa_result else [],
                "validation_seed": validation_seed,
                "validation_measurements": qaoa_result["raw_validation_samples"] if qaoa_result else [],
                "measurement_bit_order": qaoa_result["measurement_bit_order"] if qaoa_result else "basis_state_bit_i_is_vertex_i",
                "result": ({"parameters": qaoa_result["parameters"], "expected_score_exact": qaoa_result["expected_score_exact"],
                    "best_validation_score": qaoa_result["best_validation_score"],
                    "best_validation_observed_score": qaoa_result["best_validation_observed_score"],
                    "best_validation_size": qaoa_result["best_validation_size"],
                    "best_validation_selected": qaoa_result["best_validation_selected"],
                    "best_validation_feasible": qaoa_result["best_validation_feasible"],
                    "feasible_shot_fraction": qaoa_result["feasible_shot_fraction"]} if qaoa_result else None)})
            classical_records.append({"instance_index": instance_index, "n": n,
                "adjacency_sha256": instance.graph_sha256, "alpha_exhaustive": alpha,
                "numpy": {"selected": numpy_result["selected"], "size": numpy_result["size"], "feasible": numpy_result["feasible"]},
                "highs": {"selected": exact_result["selected"], "alpha": exact_result["alpha"],
                    "certified": exact_result["certified"], "consistent_with_exhaustive": highs_consistent},
                "exhaustive": {"selected": exhaustive_result["selected"], "alpha": exhaustive_result["alpha"]}})
            rows.append({
                "n": n, "instance_index": k, "graph_seed": graph_seed,
                "eligible_points": instance.eligible_count, "edge_count": len(instance.edges),
                "geometry_generation_seconds": f"{geometry_seconds:.9f}",
                "adjacency_sha256": instance.graph_sha256, "alpha_exact": alpha,
                "exact_certified": exact_result["certified"], "highs_consistent_with_exhaustive": highs_consistent,
                "numpy_mis_size": numpy_result["size"], "numpy_feasible": True,
                "numpy_qualifies": numpy_qualifies, "numpy_quality_ratio": f"{numpy_result['size'] / alpha:.9f}",
                "numpy_seconds": f"{numpy_seconds:.9f}", "highs_mis_size": exact_result["alpha"],
                "highs_certified": exact_result["certified"], "highs_seconds": f"{exact_seconds:.9f}",
                "exhaustive_seconds": f"{exhaustive_seconds:.9f}",
                "qaoa_expected_score": f"{qaoa_result['expected_score_exact']:.9f}" if qaoa_result else "",
                "qaoa_best_sample_score": f"{qaoa_result['best_validation_score']:.9f}" if qaoa_result else "",
                "qaoa_error": (qaoa_error["type"] if qaoa_error else ""),
                "qaoa_best_sample_feasible": qaoa_result["best_validation_feasible"] if qaoa_result else False,
                "qaoa_best_sample_size": qaoa_size,
                "qaoa_quality_ratio": f"{(qaoa_size / alpha) if qaoa_result and qaoa_result['best_validation_feasible'] else 0.0:.9f}",
                "qaoa_feasible_shot_fraction": f"{qaoa_result['feasible_shot_fraction']:.9f}" if qaoa_result else "",
                "qaoa_qualifies": qaoa_qualifies, "same_quality_comparison_eligible": qaoa_qualifies,
                "fastest_classical_qualifying_method": fastest_method,
                "fastest_classical_qualifying_seconds": f"{fastest_classical:.9f}",
                "numpy_end_to_end_seconds": f"{geometry_seconds + numpy_seconds:.9f}",
                "highs_end_to_end_seconds": f"{geometry_seconds + exact_seconds:.9f}",
                "exhaustive_end_to_end_seconds": f"{geometry_seconds + exhaustive_seconds:.9f}",
                "qaoa_emulator_end_to_end_seconds": f"{geometry_seconds + qaoa_seconds:.9f}" if qaoa_seconds is not None else "",
                "qaoa_emulator_to_classical_ratio": f"{qaoa_seconds / fastest_classical:.9f}" if qaoa_qualifies and qaoa_seconds is not None else "",
                "qaoa_simulator_seconds": f"{qaoa_seconds:.9f}" if qaoa_seconds is not None else "", "quality_target_size": target,
                "hardware_status": "not_executed_no_configured_qpu", "quantum_advantage": "not_demonstrated"
            })
            instance_index += 1

    with (output_dir / "pilot.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader(); writer.writerows(rows)
    (output_dir / "instances.json").write_text(json.dumps(graph_records, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    (output_dir / "seed_manifest.json").write_text(json.dumps(optimizer_manifest, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    (output_dir / "classical_solutions.json").write_text(json.dumps(classical_records, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    summary = {"schema":"heavenzfire.qave.gmis-pilot-results.v1", "status":"pilot_executed_simulator_only",
        "instances":len(rows), "all_exact_optima_certified":all(r["highs_consistent_with_exhaustive"] for r in rows),
        "all_numpy_solutions_feasible":all(r["numpy_feasible"] for r in rows),
        "qaoa_quality_target_hits":sum(bool(r["qaoa_qualifies"]) for r in rows),
        "qaoa_runs_completed":sum(not bool(r["qaoa_error"]) for r in rows),
        "same_quality_comparison_eligible_instances":sum(bool(r["same_quality_comparison_eligible"]) for r in rows),
        "qpu_executions":0, "quantum_advantage":"not_demonstrated", "rows":rows}
    (output_dir / "pilot_summary.json").write_text(json.dumps(summary, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    raw_path = output_dir / "qaoa_measurements.json.gz"
    with raw_path.open("wb") as raw_file:
        with gzip.GzipFile(fileobj=raw_file, mode="wb", filename="", mtime=0) as compressed:
            compressed.write((json.dumps(raw_qaoa_records, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8"))
    environment = {"timestamp_utc":datetime.now(timezone.utc).isoformat(),
        "git_commit":os.environ.get("GITHUB_SHA","unknown_local_commit"),
        "github_run_id":os.environ.get("GITHUB_RUN_ID"), "python":sys.version,
        "numpy":np.__version__, "scipy":scipy.__version__, "platform":platform.platform(),
        "machine":platform.machine(), "processor":platform.processor(), "logical_cpu_count":os.cpu_count(),
        "qpu_executions":0, "execution_mode":"classical_numpy_statevector_emulation"}
    (output_dir / "run_metadata.json").write_text(json.dumps(environment, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    names=["pilot.csv","instances.json","seed_manifest.json","classical_solutions.json","pilot_summary.json","qaoa_measurements.json.gz","run_metadata.json"]
    manifest={name:{"sha256":hashlib.sha256((output_dir/name).read_bytes()).hexdigest(),
                    "bytes":(output_dir/name).stat().st_size} for name in names}
    prereg_path=PACKAGE_ROOT / "config" / "preregistration.json"
    manifest["preregistration.json"]={"sha256":hashlib.sha256(prereg_path.read_bytes()).hexdigest()}
    (output_dir / "artifact_manifest.json").write_text(json.dumps(manifest, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    print("HF_QAVE_PILOT_SUMMARY=" + json.dumps(summary, sort_keys=True))
    return summary

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--output-dir", type=Path, default=PACKAGE_ROOT/"results")
    run(parser.parse_args().output_dir)
