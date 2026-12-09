"""Stronger task-informed classical baseline: polynomial-feature logistic regression."""
import json, statistics
from pathlib import Path
from run_multi_seed_benchmark import dataset
from quantum_bridge.adaptive import LogisticReadout, accuracy

def features(row):
    x,y=row[0],row[1]
    return [x,y,x*y,x*x,y*y]

def run(seed):
    train,val,test=dataset(seed)
    model=LogisticReadout(5).fit([features(x) for x,_ in train],[y for _,y in train])
    return {"seed":seed,
      "validation_accuracy":accuracy(model,[features(x) for x,_ in val],[y for _,y in val]),
      "test_accuracy":accuracy(model,[features(x) for x,_ in test],[y for _,y in test])}

def main():
    seeds=list(range(20261209,20261219))
    runs=[run(s) for s in seeds]
    vals=[r["test_accuracy"] for r in runs]
    report={"schema":"heavenzfire.classical-polynomial-baseline.v1",
      "model":"classical logistic regression with x, y, x*y, x^2, y^2 features",
      "runs":runs,"aggregate":{"mean_test_accuracy":statistics.mean(vals),
      "sample_stddev":statistics.stdev(vals),"min":min(vals),"max":max(vals)},
      "note":"Task-informed classical baseline on the same seeded partitions; not a generic neural network."}
    out=Path(__file__).resolve().parents[1]/"reports"/"classical-polynomial-baseline.json"
    out.write_text(json.dumps(report,indent=2,sort_keys=True)+"\n",encoding="utf-8")
    print(json.dumps(report,indent=2,sort_keys=True))
if __name__=="__main__": main()
