"""Train/validation/test experiment for adaptive circuit architecture selection."""
from __future__ import annotations
import json, random
from pathlib import Path
from quantum_bridge.adaptive import LogisticReadout, accuracy, circuit_features, search_architectures

def make_data(seed=20261209):
    rng = random.Random(seed)
    rows = []
    for _ in range(240):
        x, y = rng.uniform(-1.25, 1.25), rng.uniform(-1.25, 1.25)
        rows.append(([x, y, x, y], int(x * y > 0)))
    rng.shuffle(rows)
    return rows[:144], rows[144:192], rows[192:]

def classical_features(row):
    a, b = row[0], row[1]
    return [a, b, a*b, a*a, b*b]

def score_classical(train, validation, test):
    model = LogisticReadout(5).fit([classical_features(x) for x,y in train],
                                   [y for x,y in train])
    return {"validation_accuracy": accuracy(model, [classical_features(x) for x,y in validation],
                                           [y for x,y in validation]),
            "test_accuracy": accuracy(model, [classical_features(x) for x,y in test],
                                      [y for x,y in test]),
            "model": "classical-logistic-polynomial-features"}

def main():
    train, validation, test = make_data()
    tx, ty = [x for x,y in train], [y for x,y in train]
    vx, vy = [x for x,y in validation], [y for x,y in validation]
    sx, sy = [x for x,y in test], [y for x,y in test]
    best, all_candidates = search_architectures(tx, ty, vx, vy)
    test_features = [circuit_features(x, best["circuit"]) for x in sx]
    classical = score_classical(train, validation, test)
    fixed = next(c for c in all_candidates if c["depth"] == 1 and
                 c["topology"] == "chain" and c["entangler"] == "CX")
    fixed_model = LogisticReadout(len(fixed["train_features"][0])).fit(fixed["train_features"], ty)
    report = {
        "schema": "heavenzfire.adaptive-circuit-search.v1",
        "experiment": "four-qubit emulated circuit search on XOR quadrant classification",
        "seed": 20261209,
        "dataset": {"total": len(train)+len(validation)+len(test), "train": len(train),
                    "validation": len(validation), "test": len(test),
                    "split_method": "seeded shuffle; disjoint partitions",
                    "label_rule": "int(x0*x1 > 0)"},
        "search": {"candidate_count": len(all_candidates),
                   "grammar": {"depths": [0,1,2], "topologies": ["chain","ring","alternating","gyroid"],
                               "entanglers": ["CX","CZ"]},
                   "selection": "highest validation accuracy, then fewer gates"},
        "selected_circuit": {"name": best["circuit"].name, "depth": best["depth"],
                             "topology": best["topology"], "entangler": best["entangler"],
                             "gate_count": best["gate_count"],
                             "coupling_pairs": best["coupling_pairs"],
                             "operations": best["circuit"].to_dict()["operations"]},
        "metrics": {
            "adaptive_circuit": {"validation_accuracy": best["validation_accuracy"],
                                 "test_accuracy": accuracy(best["model"], test_features, sy)},
            "fixed_hardware_efficient_style": {
                "validation_accuracy": fixed["validation_accuracy"],
                "test_accuracy": accuracy(fixed_model,
                    [circuit_features(x,fixed["circuit"]) for x in sx], sy)},
            "classical_only": classical},
        "execution": {"kind": "EMULATION", "engine": "dependency-free statevector",
                      "physical_hardware": False, "quantum_advantage_claimed": False},
        "interpretation": "Small synthetic benchmark only; no claim of generalization beyond this split or quantum advantage."
    }
    out = Path(__file__).resolve().parents[1] / "reports" / "adaptive-architecture-search.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2, sort_keys=True)+"\n", encoding="utf-8")
    print(json.dumps(report, indent=2, sort_keys=True))

if __name__ == "__main__":
    main()
