"""Multi-seed benchmark with a trained classical MLP baseline."""
from __future__ import annotations
import json, math, random, statistics, time
from pathlib import Path
from quantum_bridge.adaptive import LogisticReadout, accuracy, circuit_features, search_architectures

def dataset(seed):
    rng=random.Random(seed); rows=[]
    for _ in range(300):
        x,y=rng.uniform(-1.25,1.25),rng.uniform(-1.25,1.25)
        rows.append(([x,y,x,y],int(x*y>0)))
    rng.shuffle(rows)
    return rows[:180],rows[180:240],rows[240:]

class ClassicalMLP:
    def __init__(self,inputs=2,hidden=8,seed=0):
        rng=random.Random(seed)
        self.w1=[[rng.uniform(-.3,.3) for _ in range(inputs)] for _ in range(hidden)]
        self.b1=[0.0]*hidden
        self.w2=[rng.uniform(-.3,.3) for _ in range(hidden)]
        self.b2=0.0
    @staticmethod
    def sig(z):
        if z>=0:
            e=math.exp(-min(z,700)); return 1/(1+e)
        e=math.exp(max(z,-700)); return e/(1+e)
    def prob(self,x):
        h=[math.tanh(b+sum(w*v for w,v in zip(row,x))) for row,b in zip(self.w1,self.b1)]
        return self.sig(self.b2+sum(w*v for w,v in zip(self.w2,h)))
    def fit(self,rows,labels,epochs=500,lr=.08):
        for _ in range(epochs):
            gw1=[[0.0]*2 for _ in self.w1]; gb1=[0.0]*len(self.b1)
            gw2=[0.0]*len(self.w2); gb2=0.0; oldw2=list(self.w2)
            for x,y in zip(rows,labels):
                h=[math.tanh(b+sum(w*v for w,v in zip(row,x))) for row,b in zip(self.w1,self.b1)]
                p=self.sig(self.b2+sum(w*v for w,v in zip(self.w2,h)))
                d=p-y; gb2+=d
                for j in range(len(h)): gw2[j]+=d*h[j]
                for j in range(len(h)):
                    dh=d*oldw2[j]*(1-h[j]*h[j]); gb1[j]+=dh
                    for k in range(2): gw1[j][k]+=dh*x[k]
            s=1/len(rows)
            self.w2=[w-lr*g*s for w,g in zip(self.w2,gw2)]; self.b2-=lr*gb2*s
            self.b1=[b-lr*g*s for b,g in zip(self.b1,gb1)]
            self.w1=[[w-lr*g*s for w,g in zip(row,grad)] for row,grad in zip(self.w1,gw1)]
        return self
    def score(self,rows,labels):
        return sum((self.prob(x[:2])>=.5)==bool(y) for x,y in zip(rows,labels))/len(labels)

def summary(rows,key):
    vals=[r[key] for r in rows]
    return {"mean":statistics.mean(vals),"sample_stddev":statistics.stdev(vals),
            "min":min(vals),"max":max(vals),"per_seed":vals}

def paired_bootstrap(left, right, *, seed=20261209, resamples=10000):
    """Seed-paired difference and deterministic percentile bootstrap interval."""
    differences=[a-b for a,b in zip(left,right)]
    if len(differences) < 2:
        raise ValueError("paired comparison requires at least two independent seeds")
    rng=random.Random(seed)
    means=[]
    n=len(differences)
    for _ in range(resamples):
        means.append(statistics.mean(differences[rng.randrange(n)] for _ in range(n)))
    means.sort()
    lo=means[int(0.025*resamples)]
    hi=means[min(resamples-1,int(0.975*resamples))]
    return {"comparison":"left_minus_right","mean_difference":statistics.mean(differences),
            "sample_stddev":statistics.stdev(differences),"bootstrap_95pct_ci":[lo,hi],
            "left_wins":sum(value>0 for value in differences),
            "ties":sum(value==0 for value in differences),"n_independent_seeds":n,
            "per_seed_difference":differences,"bootstrap_resamples":resamples,
            "bootstrap_seed":seed}

def classical_polynomial_features(row):
    x,y=row[0],row[1]
    return [x,y,x*y,x*x,y*y]

def run_seed(seed):
    train,val,test=dataset(seed)
    tx,ty=[x for x,y in train],[y for x,y in train]
    vx,vy=[x for x,y in val],[y for x,y in val]
    sx,sy=[x for x,y in test],[y for x,y in test]
    start=time.perf_counter(); best,candidates=search_architectures(tx,ty,vx,vy,seed=seed)
    search_seconds=time.perf_counter()-start
    entangled_best=sorted((c for c in candidates if c["depth"]>=1 and c["topology"]!="gyroid"),
        key=lambda item:(-item["validation_accuracy"],item["gate_count"],item["depth"],item["topology"],item["entangler"]))[0]
    gyroid_best=sorted((c for c in candidates if c["depth"]>=1 and c["topology"]=="gyroid"),
        key=lambda item:(-item["validation_accuracy"],item["gate_count"],item["depth"],item["entangler"]))[0]
    product_best=sorted((c for c in candidates if c["depth"]==0),
        key=lambda item:(-item["validation_accuracy"],item["gate_count"],item["topology"],item["entangler"]))[0]
    start=time.perf_counter()
    adaptive_acc=accuracy(best["model"],[circuit_features(x,best["circuit"]) for x in sx],sy)
    entangled_acc=accuracy(entangled_best["model"],[circuit_features(x,entangled_best["circuit"]) for x in sx],sy)
    gyroid_acc=accuracy(gyroid_best["model"],[circuit_features(x,gyroid_best["circuit"]) for x in sx],sy)
    product_acc=accuracy(product_best["model"],[circuit_features(x,product_best["circuit"]) for x in sx],sy)
    fixed=next(c for c in candidates if c["depth"]==1 and c["topology"]=="chain" and c["entangler"]=="CX")
    fixed_model=LogisticReadout(len(fixed["train_features"][0])).fit(fixed["train_features"],ty)
    fixed_acc=accuracy(fixed_model,[circuit_features(x,fixed["circuit"]) for x in sx],sy)
    circuit_seconds=time.perf_counter()-start
    start=time.perf_counter()
    mlp=ClassicalMLP(seed=seed+17).fit([x[:2] for x in tx],ty)
    mlp_seconds=time.perf_counter()-start; mlp_acc=mlp.score(sx,sy)
    polynomial_start=time.perf_counter()
    polynomial=LogisticReadout(5).fit([classical_polynomial_features(x) for x in tx],ty)
    polynomial_seconds=time.perf_counter()-polynomial_start
    polynomial_acc=accuracy(polynomial,[classical_polynomial_features(x) for x in sx],sy)
    interaction_rule_acc=sum((x[0]*x[1]>0)==bool(y) for x,y in zip(sx,sy))/len(sy)
    return {"seed":seed,"adaptive_validation_accuracy":best["validation_accuracy"],
      "adaptive_test_accuracy":adaptive_acc,"best_entangled_test_accuracy":entangled_acc,
      "best_non_gyroid_entangled_test_accuracy":entangled_acc,
      "best_gyroid_test_accuracy":gyroid_acc,
      "best_gyroid_validation_accuracy":gyroid_best["validation_accuracy"],
      "best_gyroid_circuit":{"depth":gyroid_best["depth"],"entangler":gyroid_best["entangler"],
                             "gate_count":gyroid_best["gate_count"],
                             "coupling_pairs":gyroid_best["coupling_pairs"]},
      "best_product_only_test_accuracy":product_acc,
      "best_entangled_validation_accuracy":entangled_best["validation_accuracy"],
      "fixed_validation_accuracy":fixed["validation_accuracy"],
      "fixed_test_accuracy":fixed_acc,"classical_mlp_test_accuracy":mlp_acc,
      "classical_polynomial_test_accuracy":polynomial_acc,
      "known_interaction_rule_test_accuracy":interaction_rule_acc,
      "selected":{"depth":best["depth"],"topology":best["topology"],
                  "entangler":best["entangler"],"gate_count":best["gate_count"]},
      "timing_seconds":{"search_including_candidate_training":search_seconds,
                        "circuit_test_evaluation":circuit_seconds,
                        "classical_mlp_training":mlp_seconds,
                        "classical_polynomial_training":polynomial_seconds},"candidate_count":len(candidates)}

def main():
    seeds=list(range(20261209,20261239)); results=[run_seed(s) for s in seeds]
    report={"schema":"heavenzfire.multi-seed-benchmark.v1",
      "experiment":"30-seed held-out adaptive four-qubit statevector search with gyroid ablation and paired classical baselines",
      "seeds":seeds,"split":{"per_seed":{"train":180,"validation":60,"test":60},
      "fresh_seeded_synthetic_dataset_per_run":True,"label":"x0*x1 > 0"},
      "protocol":{"architecture_search_candidates":24,
      "selection_metric":"validation accuracy; gate count tie-break",
      "primary_comparison":"adaptive circuit search minus task-informed polynomial-feature classical logistic baseline on per-seed held-out test sets",
      "statistical_method":"paired bootstrap over independent dataset seeds; 10000 resamples; percentile 95% interval",
      "gyroid_ablation":"best validation-selected entangled non-gyroid candidate compared with best validation-selected gyroid candidate on the same per-seed held-out test set",
      "test_policy":"held out until architecture selected",
      "classical_baseline":"8-hidden-unit tanh MLP on raw inputs plus task-informed polynomial-feature logistic regression on [x,y,x*y,x^2,y^2]; both share each seed's train/validation/test split",
      "known_rule_reference":"The synthetic label is generated by x*y > 0; its exact analytic rule is reported as a transparent task-specific oracle reference, not as a learned baseline.",
      "limitations":"Synthetic task; 30 independent seeds with 60 held-out examples each; timing is machine-specific; all circuits use classical statevector emulation; no physical QPU; no quantum advantage claim."},
      "aggregate":{"adaptive_test_accuracy":summary(results,"adaptive_test_accuracy"),
      "best_entangled_test_accuracy":summary(results,"best_entangled_test_accuracy"),
      "best_non_gyroid_entangled_test_accuracy":summary(results,"best_non_gyroid_entangled_test_accuracy"),
      "best_gyroid_test_accuracy":summary(results,"best_gyroid_test_accuracy"),
      "best_product_only_test_accuracy":summary(results,"best_product_only_test_accuracy"),
      "adaptive_zero_entanglement_selection_count":sum(r["selected"]["depth"]==0 for r in results),
      "fixed_test_accuracy":summary(results,"fixed_test_accuracy"),
      "classical_mlp_test_accuracy":summary(results,"classical_mlp_test_accuracy"),
      "classical_polynomial_test_accuracy":summary(results,"classical_polynomial_test_accuracy"),
      "known_interaction_rule_test_accuracy":summary(results,"known_interaction_rule_test_accuracy"),
      "paired_differences":{
        "adaptive_minus_fixed":paired_bootstrap([r["adaptive_test_accuracy"] for r in results],[r["fixed_test_accuracy"] for r in results]),
        "adaptive_minus_classical_mlp":paired_bootstrap([r["adaptive_test_accuracy"] for r in results],[r["classical_mlp_test_accuracy"] for r in results],seed=20261210),
        "adaptive_minus_classical_polynomial":paired_bootstrap([r["adaptive_test_accuracy"] for r in results],[r["classical_polynomial_test_accuracy"] for r in results],seed=20261211),
        "adaptive_minus_known_interaction_rule":paired_bootstrap([r["adaptive_test_accuracy"] for r in results],[r["known_interaction_rule_test_accuracy"] for r in results],seed=20261213),
        "gyroid_minus_best_non_gyroid_entangled":paired_bootstrap([r["best_gyroid_test_accuracy"] for r in results],[r["best_non_gyroid_entangled_test_accuracy"] for r in results],seed=20261212)
      },
      "architecture_search_seconds":{"mean":statistics.mean(r["timing_seconds"]["search_including_candidate_training"] for r in results)},
      "classical_mlp_training_seconds":{"mean":statistics.mean(r["timing_seconds"]["classical_mlp_training"] for r in results)},
      "classical_polynomial_training_seconds":{"mean":statistics.mean(r["timing_seconds"]["classical_polynomial_training"] for r in results)}},
      "runs":results,"execution":{"kind":"EMULATION","engine":"dependency-free statevector","physical_hardware":False}}
    out=Path(__file__).resolve().parents[1]/"reports"/"multi-seed-benchmark.json"
    out.write_text(json.dumps(report,indent=2,sort_keys=True)+"\n",encoding="utf-8")
    print(json.dumps(report,indent=2,sort_keys=True))
if __name__=="__main__": main()
