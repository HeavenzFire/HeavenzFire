"""Preregistered benchmark harness; all methods below execute classically."""
from __future__ import annotations
from dataclasses import dataclass
import math, random, time

Qubo = dict[tuple[int, int], float]

@dataclass(frozen=True)
class Instance:
    name: str
    domain: str
    variables: int
    qubo: Qubo
    provenance: str
    empirical_status: str = "synthetic instance; not customer or production data"

def energy(q: Qubo, bits: tuple[int, ...]) -> float:
    if any(bit not in (0, 1) for bit in bits):
        raise ValueError("state must be binary")
    return sum(weight * bits[i] * bits[j] for (i, j), weight in q.items())

def add(q: Qubo, i: int, j: int, value: float) -> None:
    key=(min(i,j),max(i,j)); q[key]=q.get(key,0.0)+float(value)

def square_linear(q: Qubo, coeffs: dict[int,float], constant: float, weight: float) -> None:
    # Expand weight*(constant + sum(ci*xi))**2 using xi**2=xi.
    for i,ci in coeffs.items(): add(q,i,i,weight*(ci*ci+2*constant*ci))
    for i,ci in coeffs.items():
        for j,cj in coeffs.items():
            if i<j: add(q,i,j,2*weight*ci*cj)

def benchmark_instances() -> tuple[Instance,...]:
    council={}
    for i,p in enumerate((-1.0,-.8,-.7,.6,.8,.9,-.2,.3)): add(council,i,i,p)
    for i in range(8):
        for j in range(i+1,8):
            # Symmetric disagreement penalty w*|xi-xj| = w*xi + w*xj - 2w*xi*xj.
            weight=.18 if (i+j)%3 else .32
            add(council,i,i,weight); add(council,j,j,weight); add(council,i,j,-2*weight)
    ledger={}
    for i,c in enumerate((.9,.2,.6,.3,1.1,.4)): add(ledger,i,i,c)
    square_linear(ledger,{i:1.0 for i in range(6)},-2.0,2.5)
    for i,j in ((0,1),(2,3),(4,5),(0,4)): add(ledger,i,j,3.0)
    pbpk={}
    coeff={0:.7,1:1.4,2:2.1}
    square_linear(pbpk,coeff,-2.6,1.0)
    for i,c in coeff.items(): add(pbpk,i,i,.025*(i+1)*c)
    topology={}
    def v(s,d): return s*3+d
    for s in range(3): square_linear(topology,{v(s,d):1.0 for d in range(3)},-1.0,4.0)
    for d in range(3): square_linear(topology,{v(s,d):1.0 for s in range(3)},-1.0,4.0)
    costs=((0.,1.,2.),(1.5,0.,.8),(.7,1.8,0.))
    for s in range(3):
        for d in range(3): add(topology,v(s,d),v(s,d),costs[s][d])
    return (
      Instance("council-consensus-8","council consensus",8,council,"synthetic delegate preferences and pairwise disagreement"),
      Instance("ledger-recovery-6","ledger recovery",6,ledger,"synthetic record costs, cardinality and conflict penalties"),
      Instance("pbpk-parameter-fit-3","PBPK parameter search",3,pbpk,"synthetic scalar response fit; not a physiological PBPK model"),
      Instance("topology-assignment-3x3","topology mapping",9,topology,"synthetic 3x3 one-to-one assignment and mapping costs"),
    )

def exhaustive_oracle(instance: Instance) -> dict:
    best=math.inf; state=None
    for mask in range(1<<instance.variables):
        candidate=tuple((mask>>i)&1 for i in range(instance.variables))
        value=energy(instance.qubo,candidate)
        if value<best: state,best=candidate,value
    return {"state":state,"energy":best,"evaluations":1<<instance.variables,"method":"exact exhaustive classical oracle"}

def classical_local_search(instance: Instance, *, seed: int, budget: int) -> dict:
    rng=random.Random(seed); state=[rng.randrange(2) for _ in range(instance.variables)]
    current=energy(instance.qubo,tuple(state)); best_state,best=tuple(state),current; evaluations=1
    while evaluations<budget:
        candidate=state.copy(); bit=rng.randrange(instance.variables); candidate[bit]^=1
        value=energy(instance.qubo,tuple(candidate)); evaluations+=1
        if value<current: state,current=candidate,value
        if value<best: best_state,best=tuple(candidate),value
    return {"state":best_state,"energy":best,"evaluations":evaluations,"method":"classical randomized single-bit descent"}


def classical_simulated_annealing(instance: Instance, *, seed: int, budget: int,
        temperature_start: float=3.0, temperature_end: float=.05) -> dict:
    """Single-replica classical simulated annealing baseline."""
    if budget<1 or temperature_start<=0 or temperature_end<=0:
        raise ValueError("invalid classical annealing parameters")
    rng=random.Random(seed); state=[rng.randrange(2) for _ in range(instance.variables)]
    current=energy(instance.qubo,tuple(state)); best_state,best=tuple(state),current
    evaluations=1
    while evaluations<budget:
        progress=evaluations/max(1,budget-1)
        temp=temperature_start*(temperature_end/temperature_start)**progress
        candidate=state.copy(); candidate[rng.randrange(instance.variables)]^=1
        value=energy(instance.qubo,tuple(candidate)); evaluations+=1; delta=value-current
        if delta<=0 or rng.random()<math.exp(-delta/temp): state,current=candidate,value
        if value<best: best_state,best=tuple(candidate),value
    return {"state":best_state,"energy":best,"evaluations":evaluations,
            "method":"classical single-replica simulated annealing"}

def quantum_inspired_annealing_emulation(instance: Instance, *, seed: int, budget: int,
        replicas: int=4, temperature_start: float=3.0, temperature_end: float=.05) -> dict:
    """Classical replica simulated annealing; no quantum hardware or circuit."""
    if replicas<1 or budget<replicas or temperature_start<=0 or temperature_end<=0:
        raise ValueError("invalid annealing parameters")
    rng=random.Random(seed)
    states=[[rng.randrange(2) for _ in range(instance.variables)] for _ in range(replicas)]
    values=[energy(instance.qubo,tuple(s)) for s in states]; evaluations=replicas
    k=min(range(replicas),key=lambda n:values[n]); best_state,best=tuple(states[k]),values[k]
    while evaluations<budget:
        k=evaluations%replicas; progress=evaluations/max(1,budget-1)
        temp=temperature_start*(temperature_end/temperature_start)**progress
        candidate=states[k].copy(); candidate[rng.randrange(instance.variables)]^=1
        value=energy(instance.qubo,tuple(candidate)); evaluations+=1; delta=value-values[k]
        if delta<=0 or rng.random()<math.exp(-delta/temp): states[k],values[k]=candidate,value
        if value<best: best_state,best=tuple(candidate),value
    return {"state":best_state,"energy":best,"evaluations":evaluations,
      "method":"quantum-inspired simulated-annealing emulation (classical)",
      "parameters":{"replicas":replicas,"temperature_start":temperature_start,"temperature_end":temperature_end,"seed":seed}}

def run_comparison(*,seed:int=20261219,budget:int=4096)->list[dict]:
    rows=[]
    for idx,item in enumerate(benchmark_instances()):
        start=time.perf_counter(); descent=classical_local_search(item,seed=seed+idx,budget=budget); descent_time=time.perf_counter()-start
        start=time.perf_counter(); classical_sa=classical_simulated_annealing(item,seed=seed+idx,budget=budget); classical_sa_time=time.perf_counter()-start
        start=time.perf_counter(); emulated=quantum_inspired_annealing_emulation(item,seed=seed+idx,budget=budget); emulated_time=time.perf_counter()-start
        oracle=exhaustive_oracle(item)
        best_classical=min((descent,classical_sa),key=lambda row:row["energy"])
        rows.append({"instance":item.name,"domain":item.domain,"variables":item.variables,"qubo_terms":len(item.qubo),
          "seed":seed+idx,"evaluation_budget_each":budget,
          "classical_local_search":{**descent,"solver_wall_seconds":descent_time},
          "classical_simulated_annealing":{**classical_sa,"solver_wall_seconds":classical_sa_time},
          "best_classical_heuristic":best_classical,
          "quantum_inspired_emulation":{**emulated,"solver_wall_seconds":emulated_time},
          "exact_oracle":oracle,"best_classical_gap_to_oracle":best_classical["energy"]-oracle["energy"],
          "emulation_gap_to_oracle":emulated["energy"]-oracle["energy"],
          "timing_scope":"solver-only; excludes import, instance construction, orchestration and external device overhead",
          "quantum_advantage_claim":False,"empirical_status":item.empirical_status})
    return rows
