"""Execute nine P0 instances; freeze graph matrices and preserve all outcomes."""
import argparse,csv,hashlib,json
from pathlib import Path
import numpy as np
from gyroid_instances import generate_instance
from numpy_mis import solve as numpy_solve
from exact_mis import solve as exact_solve
from qaoa_mis import optimize
from timing import timed_call
from verify import verify_pilot


def canonical_hash(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(",",":")).encode()).hexdigest()


def run(output):
    output=Path(output); output.parent.mkdir(parents=True,exist_ok=True)
    instance_dir=output.parent/"instances"; instance_dir.mkdir(parents=True,exist_ok=True)
    rows=[]; artifact_paths=[]; ordinal=0
    for n in (8,12,16):
        for k in range(3):
            instance=generate_instance(n,k); a=np.asarray(instance["adjacency"],dtype=np.uint8)
            nr,nt=timed_call(numpy_solve,a,seed=20261227+ordinal,restarts=64)
            er,et=timed_call(exact_solve,a)
            qr,qt=timed_call(optimize,a,optimizer_seed=20261227+ordinal*3)
            checks=verify_pilot(instance,nr,er,qr)
            if not all((checks["hash"],checks["exact"],checks["exact_matches_exhaustive"],checks["numpy_feasible"],checks["qaoa_execution_valid"])):
                raise RuntimeError(f"verification failure n={n} k={k}: {checks}")
            instance_file=instance_dir/f"n{n}-k{k}.json"
            detail={"schema":"heavenzfire.qave.pilot-record.v1","instance":instance,
                    "numpy_result":nr,"exact_result":er,"qaoa_simulator_result":qr,
                    "verification":checks,"timings_seconds":{"numpy":nt,"exact":et,"qaoa_simulator":qt},
                    "qpu":{"executed":False,"time":"PENDING_NOT_EXECUTED"}}
            instance_file.write_text(json.dumps(detail,indent=2,sort_keys=True)+"\n",encoding="utf-8")
            artifact_paths.append(instance_file)
            rows.append({"experiment_id":"HF-QAVE-GMIS-001-P0","n":n,"k":k,"graph_seed":instance["seed"],
              "instance_sha256":instance["instance_sha256"],"adjacency_sha256":instance["adjacency_sha256"],
              "instance_artifact":f"instances/{instance_file.name}","edge_count":int(a.sum()//2),
              "numpy_size":nr["size"],"numpy_time_s":f"{nt:.9f}","exact_alpha":er["size"],
              "exhaustive_alpha":checks["exhaustive_alpha"],"exact_matches_exhaustive":checks["exact_matches_exhaustive"],
              "exact_time_s":f"{et:.9f}","exact_nodes":er["nodes_visited"],"qaoa_sim_size":qr["size"],
              "qaoa_sim_feasible":qr["feasible"],"qaoa_sim_time_s":f"{qt:.9f}",
              "qaoa_evaluations":qr["evaluations_total"],"qaoa_simulator_samples":qr["simulator_samples"],
              "quality_target":checks["quality_target"],"numpy_meets_quality":checks["numpy_meets_quality"],
              "qaoa_sim_meets_quality":checks["qaoa_sim_meets_quality"],"qpu_time":"PENDING_NOT_EXECUTED",
              "qpu_quality":"PENDING_NOT_EXECUTED","speedup":"NOT_COMPUTABLE_NO_QPU",
              "hash_valid":checks["hash"],"exact_optimum_certified":checks["exact"],
              "solutions_feasible":checks["numpy_feasible"] and checks["qaoa_sim_feasible"],"quantum_advantage":False})
            ordinal+=1
    with output.open("w",newline="",encoding="utf-8") as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
    files=[{"path":str(p.relative_to(output.parent)),"sha256":hashlib.sha256(p.read_bytes()).hexdigest()} for p in artifact_paths]
    manifest={"schema":"heavenzfire.qave.artifact-manifest.v1","experiment_id":"HF-QAVE-GMIS-001-P0",
              "csv":{"path":output.name,"sha256":hashlib.sha256(output.read_bytes()).hexdigest()},
              "instances":files,"instance_count":len(files),"qpu_executions":0,"quantum_advantage":False}
    manifest["manifest_sha256"]=canonical_hash(manifest)
    (output.parent/"manifest.json").write_text(json.dumps(manifest,indent=2,sort_keys=True)+"\n",encoding="utf-8")
    return rows


if __name__=="__main__":
    p=argparse.ArgumentParser(); p.add_argument("--output",default="heavenzfire-qave/results/pilot.csv"); args=p.parse_args()
    rows=run(args.output)
    compact=[{k:r[k] for k in ("n","k","edge_count","numpy_size","exact_alpha","qaoa_sim_size","qaoa_sim_meets_quality","numpy_time_s","exact_time_s","qaoa_sim_time_s")} for r in rows]
    print(json.dumps({"instances":len(rows),"exact_optima_certified":sum(x["exact_optimum_certified"] is True for x in rows),
      "exact_exhaustive_crosschecks":sum(x["exact_matches_exhaustive"] is True for x in rows),
      "qpu_executions":0,"quantum_advantage":False,"results":compact,"result_file":args.output},sort_keys=True))
