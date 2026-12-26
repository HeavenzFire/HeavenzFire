"""Feasibility and provenance checks independent of optimizer."""
import hashlib,json,math
import numpy as np
from gyroid_instances import verify_instance


def verify_solution(adjacency,vertices):
    a=np.asarray(adjacency,dtype=np.uint8)
    return len(set(vertices))==len(vertices) and all(0<=v<len(a) for v in vertices) and all(a[x,y]==0 for i,x in enumerate(vertices) for y in vertices[i+1:])


def verify_pilot(instance,numpy_result,exact_result,qaoa_result):
    a=np.asarray(instance["adjacency"],dtype=np.uint8); h=verify_instance(instance)
    exact=h and verify_solution(a,exact_result["vertices"]) and exact_result["certified_optimum"]
    np_ok=verify_solution(a,numpy_result["vertices"])
    q_ok=verify_solution(a,qaoa_result["vertices"]) and qaoa_result["execution_mode"]=="simulation" and qaoa_result["physical_qubits"] is False and math.isclose(qaoa_result["statevector_norm"],1,abs_tol=1e-10)
    target=math.ceil(.95*exact_result["size"])
    return {"hash":bool(h),"exact":bool(exact),"numpy_feasible":bool(np_ok),"qaoa_sim_feasible":bool(q_ok),
            "quality_target":target,"numpy_meets_quality":bool(np_ok and numpy_result["size"]>=target),
            "qaoa_sim_meets_quality":bool(q_ok and qaoa_result["size"]>=target),"qpu_executed":False,"quantum_advantage":False}
