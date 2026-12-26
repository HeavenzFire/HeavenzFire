"""Independent feasibility, provenance, and exhaustive-optimum checks."""
import math
import numpy as np
from gyroid_instances import verify_instance


def verify_solution(adjacency,vertices):
    a=np.asarray(adjacency,dtype=np.uint8)
    return len(set(vertices))==len(vertices) and all(0<=v<len(a) for v in vertices) and all(a[x,y]==0 for i,x in enumerate(vertices) for y in vertices[i+1:])


def exhaustive_alpha(adjacency):
    """Independent subset enumeration; deliberately separate from branch-and-bound."""
    a=np.asarray(adjacency,dtype=np.uint8)
    if a.ndim!=2 or a.shape[0]!=a.shape[1] or len(a)>20:
        raise ValueError("exhaustive verifier requires a square graph with at most 20 vertices")
    n=len(a); best=0
    for mask in range(1<<n):
        size=mask.bit_count()
        if size<=best: continue
        vertices=[i for i in range(n) if mask&(1<<i)]
        if all(a[x,y]==0 for i,x in enumerate(vertices) for y in vertices[i+1:]):
            best=size
    return best


def verify_pilot(instance,numpy_result,exact_result,qaoa_result):
    a=np.asarray(instance["adjacency"],dtype=np.uint8); h=verify_instance(instance)
    exhaustive=exhaustive_alpha(a)
    exact=(h and verify_solution(a,exact_result["vertices"]) and exact_result["certified_optimum"]
           and exact_result["size"]==exhaustive)
    np_ok=verify_solution(a,numpy_result["vertices"])
    qaoa_execution_valid=(qaoa_result["execution_mode"]=="simulation" and qaoa_result["physical_qubits"] is False
                          and math.isclose(qaoa_result["statevector_norm"],1,abs_tol=1e-10))
    qaoa_feasible=verify_solution(a,qaoa_result["vertices"])
    target=math.ceil(.95*exhaustive)
    return {"hash":bool(h),"exact":bool(exact),"exhaustive_alpha":exhaustive,
            "exact_matches_exhaustive":bool(exact and exact_result["size"]==exhaustive),
            "numpy_feasible":bool(np_ok),"qaoa_execution_valid":bool(qaoa_execution_valid),
            "qaoa_sim_feasible":bool(qaoa_feasible),"quality_target":target,
            "numpy_meets_quality":bool(np_ok and numpy_result["size"]>=target),
            "qaoa_sim_meets_quality":bool(qaoa_execution_valid and qaoa_feasible and qaoa_result["size"]>=target),
            "qpu_executed":False,"quantum_advantage":False}
