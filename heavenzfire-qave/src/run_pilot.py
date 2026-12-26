"""Execute nine P0 instances; QPU columns remain explicitly pending."""
import argparse,csv,json
from pathlib import Path
import numpy as np
from gyroid_instances import generate_instance
from numpy_mis import solve as numpy_solve
from exact_mis import solve as exact_solve
from qaoa_mis import optimize
from timing import timed_call
from verify import verify_pilot


def run(output):
    rows=[]; ordinal=0
    for n in (8,12,16):
        for k in range(3):
            instance=generate_instance(n,k); a=np.asarray(instance["adjacency"],dtype=np.uint8)
            nr,nt=timed_call(numpy_solve,a,seed=20261227+ordinal,restarts=64)
            er,et=timed_call(exact_solve,a)
            qr,qt=timed_call(optimize,a,optimizer_seed=20261227+ordinal*3)
            checks=verify_pilot(instance,nr,er,qr)
            if not all((checks["hash"],checks["exact"],checks["exact_matches_exhaustive"],checks["numpy_feasible"],checks["qaoa_execution_valid"])):
                raise RuntimeError(f"verification failure n={n} k={k}: {checks}")
            rows.append({"experiment_id":"HF-QAVE-GMIS-001-P0","n":n,"k":k,"graph_seed":instance["seed"],
              "instance_sha256":instance["instance_sha256"],"adjacency_sha256":instance["adjacency_sha256"],
              "edge_count":int(a.sum()//2),"numpy_size":nr["size"],"numpy_time_s":f"{nt:.9f}",
              "exact_alpha":er["size"],"exhaustive_alpha":checks["exhaustive_alpha"],
              "exact_matches_exhaustive":checks["exact_matches_exhaustive"],
              "exact_time_s":f"{et:.9f}","exact_nodes":er["nodes_visited"],
              "qaoa_sim_size":qr["size"],"qaoa_sim_feasible":qr["feasible"],"qaoa_sim_time_s":f"{qt:.9f}",
              "qaoa_evaluations":qr["evaluations_total"],"qaoa_simulator_samples":qr["simulator_samples"],
              "quality_target":checks["quality_target"],"numpy_meets_quality":checks["numpy_meets_quality"],
              "qaoa_sim_meets_quality":checks["qaoa_sim_meets_quality"],"qpu_time":"PENDING_NOT_EXECUTED",
              "qpu_quality":"PENDING_NOT_EXECUTED","speedup":"NOT_COMPUTABLE_NO_QPU",
              "hash_valid":checks["hash"],"exact_optimum_certified":checks["exact"],
              "solutions_feasible":checks["numpy_feasible"] and checks["qaoa_sim_feasible"],"quantum_advantage":False})
            ordinal+=1
    output=Path(output); output.parent.mkdir(parents=True,exist_ok=True)
    with output.open("w",newline="",encoding="utf-8") as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
    return rows


if __name__=="__main__":
    p=argparse.ArgumentParser(); p.add_argument("--output",default="heavenzfire-qave/results/pilot.csv"); args=p.parse_args()
    rows=run(args.output)
    compact=[{k:r[k] for k in ("n","k","edge_count","numpy_size","exact_alpha","qaoa_sim_size","qaoa_sim_meets_quality","numpy_time_s","exact_time_s","qaoa_sim_time_s")} for r in rows]
    print(json.dumps({"instances":len(rows),"exact_optima_certified":sum(x["exact_optimum_certified"] is True for x in rows),
      "exact_exhaustive_crosschecks":sum(x["exact_matches_exhaustive"] is True for x in rows),
      "qpu_executions":0,"quantum_advantage":False,"results":compact,"result_file":args.output},sort_keys=True))
