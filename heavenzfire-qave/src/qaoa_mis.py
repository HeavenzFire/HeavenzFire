"""p=1 QAOA MIS implemented as classical statevector simulation only."""
import numpy as np
from scipy.optimize import minimize


def costs(adjacency):
    a=np.asarray(adjacency,dtype=np.uint8); n=len(a)
    idx=np.arange(1<<n,dtype=np.uint32)
    bits=((idx[:,None]>>np.arange(n,dtype=np.uint32))&1).astype(float)
    values=bits.sum(axis=1)
    for i,j in np.argwhere(np.triu(a,1)!=0): values-=2.0*bits[:,i]*bits[:,j]
    return values


def statevector(adjacency,gamma,beta):
    n=len(adjacency); c=costs(adjacency)
    state=np.full(1<<n,1/np.sqrt(1<<n),dtype=np.complex128)*np.exp(-1j*gamma*c)
    idx=np.arange(1<<n,dtype=np.uint32); co,si=np.cos(beta),np.sin(beta)
    for q in range(n):
        bit=np.uint32(1<<q); zero=idx[(idx&bit)==0]; one=zero|bit
        x,y=state[zero].copy(),state[one].copy()
        state[zero]=co*x-1j*si*y; state[one]=-1j*si*x+co*y
    p=np.abs(state)**2
    if not np.isfinite(p).all() or abs(float(p.sum())-1)>1e-10: raise ArithmeticError("statevector normalization failed")
    return state,c


def optimize(adjacency,optimizer_seed):
    a=np.asarray(adjacency,dtype=np.uint8); n=len(a)
    if a.ndim!=2 or a.shape[0]!=a.shape[1] or not np.array_equal(a,a.T): raise ValueError("adjacency must be square symmetric")
    if n>16: raise ValueError("P0 statevector bound is 16 qubits")
    rng=np.random.default_rng(optimizer_seed); best=None; starts=[]; evaluations=0; opt_shots=0
    c=costs(a)
    for start in range(3):
        initial=rng.uniform(0,2*np.pi,2)
        def objective(params):
            nonlocal evaluations,opt_shots
            state,_=statevector(a,float(params[0]),float(params[1])); p=np.abs(state)**2
            draws=rng.choice(len(p),size=2048,p=p/p.sum()); evaluations+=1; opt_shots+=2048
            return -float(np.mean(c[draws]))
        result=minimize(objective,initial,method="COBYLA",options={"maxiter":30,"rhobeg":0.5,"tol":1e-3})
        gamma,beta=map(float,result.x); state,_=statevector(a,gamma,beta)
        starts.append({"start":start,"evaluations":int(result.nfev),"success":bool(result.success),"estimated_objective":float(-result.fun)})
        if best is None or -float(result.fun)>best["objective"]:
            best={"objective":-float(result.fun),"gamma":gamma,"beta":beta,"p":np.abs(state)**2}
    vrng=np.random.default_rng(optimizer_seed+999983)
    draws=vrng.choice(len(best["p"]),size=2048,p=best["p"]/best["p"].sum())
    chosen=max((int(i) for i in draws),key=lambda i:(c[i],-i))
    vertices=[i for i in range(n) if chosen&(1<<i)]
    feasible=all(a[x,y]==0 for i,x in enumerate(vertices) for y in vertices[i+1:])
    return {"algorithm":"QAOA","p":1,"optimizer":"COBYLA","parameter_starts":3,"evaluations_total":evaluations,
            "optimizer_shots":opt_shots,"validation_shots":2048,"simulator_samples":opt_shots+2048,
            "execution_mode":"simulation","physical_qubits":False,"starts":starts,"gamma":best["gamma"],
            "beta":best["beta"],"vertices":vertices,"size":len(vertices),"feasible":bool(feasible),
            "statevector_norm":float(best["p"].sum())}
