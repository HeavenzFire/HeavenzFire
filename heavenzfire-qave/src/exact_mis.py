"""Bitset branch-and-bound exact MIS solver, bounded to 40 vertices."""
import numpy as np


def solve(adjacency):
    a=np.asarray(adjacency,dtype=np.uint8)
    if a.ndim!=2 or a.shape[0]!=a.shape[1] or not np.array_equal(a,a.T): raise ValueError("adjacency must be square symmetric")
    n=len(a)
    if n>40: raise ValueError("exact pilot solver bound is 40 vertices")
    neighbors=[]
    for i in range(n):
        mask=0
        for j in range(n):
            if a[i,j]: mask|=1<<j
        neighbors.append(mask)
    best=0; best_size=0; visited=0
    def search(candidates,chosen):
        nonlocal best,best_size,visited
        visited+=1
        size=chosen.bit_count()
        if size+candidates.bit_count()<=best_size: return
        if not candidates:
            if size>best_size: best,best_size=chosen,size
            return
        vs=[v for v in range(n) if candidates&(1<<v)]
        v=max(vs,key=lambda x:((neighbors[x]&candidates).bit_count(),-x)); bit=1<<v
        search(candidates&~neighbors[v]&~bit,chosen|bit)
        search(candidates&~bit,chosen)
    search((1<<n)-1,0)
    vertices=[i for i in range(n) if best&(1<<i)]
    if any(a[x,y] for i,x in enumerate(vertices) for y in vertices[i+1:]): raise AssertionError("infeasible exact result")
    return {"solver":"bitset_branch_and_bound","vertices":vertices,"size":best_size,"certified_optimum":True,"nodes_visited":visited}
