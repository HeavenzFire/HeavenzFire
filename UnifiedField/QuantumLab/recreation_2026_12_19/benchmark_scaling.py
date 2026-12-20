"""Exact p=1 QAOA statevector simulation versus deterministic classical heuristics.
All statevector work is performed on a classical CPU using NumPy; no quantum hardware.
"""
import math, random, time
from dataclasses import dataclass
import numpy as np

@dataclass(frozen=True)
class Instance:
    family: str
    n: int
    qubo: dict
    seed: int

def add(q,i,j,w):
    k=(min(i,j),max(i,j)); q[k]=q.get(k,0.0)+float(w)

def energy(q,bits):
    if any(x not in (0,1) for x in bits): raise ValueError("binary state required")
    return sum(w*bits[i]*bits[j] for (i,j),w in q.items())

def ternary_gate(candidate,incumbent,tol=1e-12):
    d=candidate-incumbent
    return 1 if d < -tol else (-1 if d > tol else 0)

def make_instance(family,n,seed):
    if n<2 or n>24: raise ValueError("n must be in [2,24]")
    if family not in ("council_consensus","topology_mapping","parameter_search"): raise ValueError("unknown family")
    r=random.Random(seed); q={}
    if family=="council_consensus":
        for i in range(n):
            add(q,i,i,r.uniform(-1,1))
            for j in range(i+1,n):
                if j-i<=2 or r.random()<.08:
                    w=r.uniform(.05,.4)
                    add(q,i,i,w); add(q,j,j,w); add(q,i,j,-2*w)
    elif family=="topology_mapping":
        for i in range(n):
            add(q,i,i,r.uniform(-.5,.5)); add(q,i,(i+1)%n,r.uniform(.15,.8))
            if n>4 and i%3==0: add(q,i,(i+3)%n,r.uniform(-.2,.2))
    else:
        target=[r.randrange(2) for _ in range(n)]
        for i in range(n):
            add(q,i,i,(1 if target[i] else -1)+r.uniform(-.15,.15))
            if i+1<n: add(q,i,i+1,r.uniform(-.25,.25))
    return Instance(family,n,q,seed)

def energy_vector(q,n):
    states=np.arange(1<<n,dtype=np.uint32); out=np.zeros(1<<n,dtype=np.float64)
    for (i,j),w in q.items():
        bi=((states>>i)&1).astype(np.float64)
        out += w*bi if i==j else w*bi*((states>>j)&1)
    return out

def exact_statevector_qaoa(x,gamma=.7,beta=.3,shots=4096,seed=20261219):
    if shots<1: raise ValueError("shots must be positive")
    n=x.n; size=1<<n; costs=energy_vector(x.qubo,n)
    state=np.full(size,1/math.sqrt(size),dtype=np.complex128)
    state *= np.exp(-1j*gamma*costs)
    tensor=state.reshape((2,)*n); c=math.cos(beta); z=-1j*math.sin(beta)
    for axis in range(n):
        moved=np.moveaxis(tensor,axis,-1)
        pairs=moved.reshape(-1,2)
        a=pairs[:,0].copy(); b=pairs[:,1].copy()
        pairs[:,0]=c*a+z*b; pairs[:,1]=z*a+c*b
        moved[...] = pairs.reshape(moved.shape)
    probs=np.abs(tensor.reshape(size))**2; probs/=probs.sum()
    draws=np.random.default_rng(seed).choice(size,size=shots,p=probs)
    samples=[(energy(x.qubo,tuple((int(k)>>i)&1 for i in range(n))),int(k)) for k in draws]
    best,k=min(samples,key=lambda y:y[0])
    optimum=float(np.min(costs))
    return {"method":"exact p=1 QAOA statevector emulation (classical)",
      "statevector_dimension":size,"statevector_bytes":int(state.nbytes),
      "statevector_objective_evaluations":size,"shots":shots,
      "shot_objective_evaluations":shots,"circuit_layers":1,
      "parameters":{"gamma":gamma,"beta":beta},"parameter_count":2,
      "parameter_search_evaluations":0,"expected_energy":float(np.dot(probs,costs)),
      "best_sample_energy":best,"best_sample_state":tuple((k>>i)&1 for i in range(n)),
      "exact_optimum_energy":optimum,
      "sample_optimality_gap":best-optimum if optimum is not None else None,
      "seed":seed,"quantum_hardware":False}

def classical_baseline(x,seed=20261219,evaluations=4096,restarts=8):
    if restarts<1 or evaluations<restarts: raise ValueError("evaluations >= restarts >= 1")
    r=random.Random(seed); best=math.inf; best_bits=None; used=0
    per=evaluations//restarts
    for _ in range(restarts):
        if used >= evaluations:
            break
        bits=[r.randrange(2) for _ in range(x.n)]
        cur=energy(x.qubo,tuple(bits)); used+=1; local=cur; local_bits=tuple(bits)
        for step in range(per-1):
            if used >= evaluations:
                break
            t=step/max(1,per-2); temp=2.5*(.03/2.5)**t
            cand=bits.copy(); cand[r.randrange(x.n)]^=1
            val=energy(x.qubo,tuple(cand)); used+=1
            if val<=cur or r.random()<math.exp(-(val-cur)/temp): bits,cur=cand,val
            if val<local: local,local_bits=val,tuple(cand)
        improved=True
        while improved and used<evaluations:
            improved=False
            for i in range(x.n):
                cand=list(local_bits); cand[i]^=1
                val=energy(x.qubo,tuple(cand)); used+=1
                if val<local: local,local_bits,improved=val,tuple(cand),True
                if used>=evaluations: break
        if local<best: best,best_bits=local,local_bits
        if used>=evaluations: break
    return {"method":"best-of-restarts simulated annealing + greedy polish",
      "best_energy":best,"best_state":best_bits,"objective_evaluations":used,
      "restarts":restarts,"parameters":{"temperature_start":2.5,"temperature_end":.03,"restarts":restarts},
      "parameter_count":3}

def classical_exact_enumeration(x):
    """Exact classical baseline: evaluate every one of the 2^n binary states."""
    t0=time.perf_counter()
    costs=energy_vector(x.qubo,x.n)
    k=int(np.argmin(costs))
    bits=tuple((k>>i)&1 for i in range(x.n))
    return {"method":"exact classical exhaustive enumeration",
      "best_energy":float(costs[k]),"best_state":bits,
      "objective_evaluations":1<<x.n,"wall_seconds":time.perf_counter()-t0,
      "parameter_count":0}

def run_scaling(families=("council_consensus","topology_mapping","parameter_search"),
                sizes=(8,12,16,20,24),seeds=(11,22,33),shots=4096,
                classical_evaluations=4096,gamma=.7,beta=.3):
    rows=[]
    for f in families:
        for n in sizes:
            for seed in seeds:
                x=make_instance(f,n,seed)
                t=time.perf_counter(); c=classical_baseline(x,seed,evaluations=classical_evaluations); ct=time.perf_counter()-t
                exact=classical_exact_enumeration(x)
                best_classical=exact if exact["best_energy"]<=c["best_energy"] else {**c,"wall_seconds":ct}
                t=time.perf_counter(); q=exact_statevector_qaoa(x,gamma,beta,shots,seed); qt=time.perf_counter()-t
                gate=ternary_gate(q["best_sample_energy"],best_classical["best_energy"])
                rows.append({"family":f,"n":n,"seed":seed,"qubo_terms":len(x.qubo),
                  "classical_heuristic":{**c,"wall_seconds":ct},
                  "classical_exact":exact,"best_classical":best_classical,
                  "statevector":{**q,"wall_seconds":qt},
                  "candidate_optimality_gap":q["best_sample_energy"]-exact["best_energy"],
                  "ternary":gate,"ternary_label":{1:"ALLOW",0:"ABSTAIN",-1:"DENY"}[gate],
                  "advantage_claim":False})
    return rows
