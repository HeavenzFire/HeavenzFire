"""NumPy greedy/restart/local-improvement MIS baseline."""
import numpy as np


def independent(matrix, vertices):
    return all(matrix[a,b] == 0 for i,a in enumerate(vertices) for b in vertices[i+1:])


def solve(adjacency, seed, restarts=64):
    a=np.asarray(adjacency,dtype=np.uint8)
    if a.ndim!=2 or a.shape[0]!=a.shape[1] or not np.array_equal(a,a.T): raise ValueError("adjacency must be square symmetric")
    if not isinstance(restarts,int) or isinstance(restarts,bool) or restarts<1: raise ValueError("invalid restart count")
    rng=np.random.default_rng(seed); best=[]
    for _ in range(restarts):
        chosen=[]
        for v in rng.permutation(len(a)).tolist():
            if all(a[v,u]==0 for u in chosen): chosen.append(v)
        changed=True
        while changed:
            changed=False
            for v in range(len(a)):
                if v in chosen: continue
                conflicts=[u for u in chosen if a[v,u]]
                if len(conflicts)==1 and v<conflicts[0]:
                    chosen.remove(conflicts[0]); chosen.append(v); changed=True
        chosen.sort()
        if len(chosen)>len(best): best=chosen
    if not independent(a,best): raise AssertionError("heuristic returned infeasible set")
    return {"solver":"numpy_greedy_restarts","vertices":best,"size":len(best),"feasible":True,"seed":seed,"restarts":restarts}
