"""Reproducible benchmark for the hybrid circuit classifier and MLP."""
from __future__ import annotations

import json
from pathlib import Path

from quantum_bridge import HybridQuantumClassifier, HybridQuantumNeuralNetwork

SAMPLES = [[x] for x in (0.0, 0.3, 0.6, 0.9, 1.2, 1.5)]
LABELS = [0, 0, 0, 1, 1, 1]


def evaluate(name, model, epochs, learning_rate):
    initial_loss = model.loss(SAMPLES, LABELS)
    history = model.fit(
        SAMPLES, LABELS, epochs=epochs, learning_rate=learning_rate
    )
    probabilities = [model.predict_proba(sample) for sample in SAMPLES]
    predictions = [int(p >= 0.5) for p in probabilities]
    accuracy = sum(p == y for p, y in zip(predictions, LABELS)) / len(LABELS)
    return {
        "name": name,
        "initial_binary_cross_entropy": initial_loss,
        "final_binary_cross_entropy": model.loss(SAMPLES, LABELS),
        "accuracy": accuracy,
        "epochs": epochs,
        "learning_rate": learning_rate,
        "predictions": predictions,
        "probabilities": probabilities,
        "model_parameters": model.to_dict(),
        "loss_decreased": history[-1] < history[0] and history[-1] < initial_loss,
    }


classifier = HybridQuantumClassifier(num_features=1, depth=1, seed=2026)
neural_network = HybridQuantumNeuralNetwork(
    num_features=1, hidden_units=4, depth=1, seed=2026
)
results = [
    evaluate("variational-circuit-plus-logistic-head", classifier, 120, 0.2),
    evaluate("variational-circuit-plus-one-hidden-layer-mlp", neural_network, 160, 0.25),
]
report = {
    "schema": "heavenzfire.hybrid-learning-experiment.v1",
    "experiment": "one-dimensional binary threshold classification",
    "dataset": [{"input_angle_radians": x[0], "label": y}
                for x, y in zip(SAMPLES, LABELS)],
    "feature_encoding": "RY(input_angle) per circuit feature",
    "quantum_feature_engine": "dependency-free statevector emulation",
    "circuit_training_gradient": "parameter-shift",
    "classical_training_gradient": "binary cross-entropy backpropagation",
    "execution_kind": "EMULATION",
    "hardware_execution": False,
    "results": results,
    "all_models_learned": all(r["loss_decreased"] and r["accuracy"] >= 5/6
                              for r in results),
}
out = Path(__file__).resolve().parents[1] / "reports" / "hybrid-learning-experiment.json"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
print(json.dumps(report, indent=2, sort_keys=True))
if not report["all_models_learned"]:
    raise SystemExit(1)
