# HeavenzFire Quantum Emulator

A local-first quantum circuit **emulation runtime** for Unified Field. It provides a defined circuit contract, provider registry, deterministic execution metadata, and independent execution engines.

## Emulation architecture

- `statevector-emulator`: dependency-free pure-state emulation of H, X, Y, Z, RX, RY, RZ, CX and CZ gates.
- `qiskit-aer`: optional Qiskit Aer circuit emulation provider.
- Bell-state and GHZ-state circuit builders, seeded measurement sampling, canonical JSON SHA-256 fingerprints, and execution records.
- Provider selection is explicit. An unavailable provider fails closed; it is never silently replaced by another backend.
- `quantum-hardware` remains unavailable until an actual physical-device adapter is configured.

The project-level term is **emulation**: the runtime reproduces a declared quantum-circuit interface and its expected state/measurement behavior using classical compute. Individual engines may use statevector or density-matrix mathematical methods internally. This terminology does not imply physical qubits, quantum speedup, or a physical quantum processor.

## Requirements and execution

Python 3.10+ for the dependency-free statevector provider. Qiskit Aer is optional and uses the isolated dependencies in `UnifiedField/quantum/requirements.txt`.

From this directory:

    py -3.12 -m quantum_bridge health
    py -3.12 -m quantum_bridge bell --shots 10000 --seed 144
    py -3.12 -m quantum_bridge ghz --qubits 4 --shots 10000 --seed 144
    py -3.12 -m unittest discover -s tests -v

## Execution record contract

Every execution record includes a versioned schema, backend ID/version, execution kind, hardware flag, circuit and circuit SHA-256, shots, seed, counts, probabilities derived from provider data, and artifact SHA-256. The statevector provider additionally returns exact statevector probabilities, amplitudes and state norm; the Aer shot-based adapter marks the statevector unavailable rather than inventing one.

The artifact hash is SHA-256 over canonical JSON before the artifact hash field is added. Identical circuit, provider version, seed and shot count are expected to produce reproducible records where the provider guarantees seeded repeatability.

## Shared provider registry

The public `quantum_bridge.QuantumBridge` facade uses a common provider contract:

- `statevector-emulator`: dependency-free statevector emulation.
- `qiskit-aer`: optional adapter to `UnifiedField/quantum/bridge/api.py`.
- `quantum-hardware`: reported unavailable until a real hardware provider is explicitly configured.

```python
from quantum_bridge import QuantumBridge, bell_state_circuit

bridge = QuantumBridge()
print(bridge.health())
result = bridge.execute(
    bell_state_circuit(),
    backend="qiskit-aer",
    shots=4096,
    seed=144,
)
```

## Unified Field orchestration boundary

The local 16-role orchestrator exposes an authenticated quantum job API at `/api/quantum/health` and `/api/quantum/execute`. It invokes the fixed `UnifiedField/quantum/quantum_runner.py` entrypoint with a bounded JSON request; it does not execute model-generated code. The integration point is a classical orchestration layer for emulated circuit jobs, not a claim that the role DAG is a physical quantum system.

## New circuit families and hybrid learning

The circuit library includes two parameterized families:

- `hardware_efficient_circuit`: layered RY/RZ rotations with linear or circular CX entanglement.
- `qaoa_maxcut_circuit`: a QAOA MaxCut construction using an H-state preparation, ZZ cost interactions, and RX mixer rotations.
- `qft_circuit`: a quantum Fourier transform and inverse transform decomposed into H, RZ and CX gates.

The `HybridQuantumClassifier` connects a variational circuit feature map to a classical logistic head. The `HybridQuantumNeuralNetwork` adds a trainable tanh hidden layer and output layer. Both encode inputs as RY rotations, apply trainable RY layers and CX entanglers, and feed per-qubit Z expectations into the classical network. Circuit angles are trained with the parameter-shift rule; classical weights are trained with binary cross-entropy backpropagation. Both use the dependency-free statevector emulation engine and Python standard library.

Example:

```python
from quantum_bridge import HybridQuantumNeuralNetwork

model = HybridQuantumNeuralNetwork(num_features=2, hidden_units=8, depth=2, seed=2026)
history = model.fit(
    samples=[[0.1, 0.2], [0.8, 1.0], [1.2, 0.4], [0.2, 1.3]],
    labels=[0, 1, 1, 0],
    epochs=100,
    learning_rate=0.08,
)
print(history[-1], model.to_dict())
```

This is a hybrid quantum-circuit emulation plus classical neural model. It does not claim physical qubits or quantum advantage. Training evidence and circuit behavior are covered by `tests/test_circuit_families.py` and `tests/test_hybrid_neural_network.py`.

```python
from quantum_bridge import HybridQuantumNeuralNetwork

model = HybridQuantumNeuralNetwork(
    num_features=2, hidden_units=8, depth=2, seed=2026
)
history = model.fit(
    samples=[[0.1, 0.2], [0.8, 1.0], [1.2, 0.4], [0.2, 1.3]],
    labels=[0, 1, 1, 0],
    epochs=100,
    learning_rate=0.08,
)
print(history[-1], model.to_dict())
```

A reproducible six-sample training experiment compares the logistic-head classifier with the one-hidden-layer MLP. Its measured predictions, probabilities, losses, learned parameters, seed and execution provenance are recorded in `reports/hybrid-learning-experiment.json`; rerun it with `python experiments/run_hybrid_learning_experiment.py`.

## Physical hardware boundary

No physical quantum hardware provider is configured. The registry reports quantum hardware unavailable and fails closed when selected. A future adapter must preserve provider/job identifiers, device identity, calibration metadata, timestamps, measurement settings, raw counts and provider job status. It must never reuse an emulation backend identity.


## Adaptive circuit architecture search

The `quantum_bridge.adaptive` module introduces a bounded architecture-search experiment. It evaluates 24 candidate circuit structures across three depths, four coupling topologies (chain, ring, alternating, periodic gyroid), and two entangler families (CX, CZ). Each candidate is evaluated by the same classical logistic readout over single- and pairwise-Z observables from the statevector emulation engine. Selection uses validation accuracy with gate count as a tie-breaker; the test partition is held out until after selection.

Run from this directory:

    python experiments/run_adaptive_architecture_search.py

The seeded report is stored at `reports/adaptive-architecture-search.json`. The single-seed architecture-search demonstration uses 144 training, 48 validation, and 48 test examples. It compares the selected circuit with a fixed chain/CX circuit and a classical-only polynomial-feature logistic model. This is a small synthetic benchmark, not evidence of broad generalization or quantum advantage. All circuit execution is classical emulation; no physical QPU is involved.


## Multi-seed benchmark and baseline discipline

Run the 30-seed held-out comparison:

    python experiments/run_multi_seed_benchmark.py

This compares validation-selected adaptive circuit search with a fixed chain/CX circuit and an eight-hidden-unit classical tanh MLP. The task-informed polynomial-feature logistic baseline is run separately:

    python experiments/run_classical_polynomial_baseline.py

Both scripts use identical seeded train/validation/test partitions (180/60/60 per seed) and write machine-readable reports under `reports/`. The MLP uses only raw two-dimensional inputs, while the polynomial baseline explicitly includes the interaction feature x*y; report both rather than treating either as a universal classical comparator.

Archived exploratory ten-seed results reported 94.7% adaptive mean accuracy, 90.2% fixed-circuit accuracy, 48.7% raw-input MLP accuracy, and 92.2% polynomial-logistic accuracy. Their paired intervals included zero; they are historical context, not the current benchmark result. The current 30-seed report calculates per-seed paired bootstrap differences and 95% percentile intervals for adaptive versus fixed, raw-input MLP, task-informed polynomial logistic, the exact known interaction rule (reported transparently as a task-specific oracle reference), and gyroid versus best non-gyroid entangled topology. It also reports seed-level win counts and retains every per-seed outcome. Do not claim superiority unless the predeclared comparison's interval and practical effect support it; all runs remain synthetic classical emulation.

All results are classical CPU statevector emulation on a small synthetic task. They do not establish physical quantum execution, generalization to real-world datasets, or quantum advantage. Timings are machine-dependent. CI regenerates the reports and validates their schema; the generated reports should be retained with the run artifacts for full result inspection.


## SPSA optimization and dynamic circuit morphogenesis

The new `quantum_bridge.optimization.SPSAOptimizer` uses simultaneous perturbation stochastic approximation: two objective evaluations estimate a full parameter gradient per iteration, independent of the number of trainable angles. Its adaptive shot heuristic increases the budget when the paired perturbation signal is small and reduces it when the signal is comfortably above the configured threshold. This is a deterministic emulation-side allocation heuristic, not a calibrated physical measurement-noise estimator.

`quantum_bridge.morphogenesis.DynamicCircuitMorphogenesis` performs bounded structural search. Each generation proposes a grown and a pruned circuit, scores both with the same objective, and retains the lowest complexity-regularized score. Maximum operations and objective evaluations are enforced. Rotation parameters can then be refined with SPSA through `optimize_parameters`.

Example:

```python
from quantum_bridge import Circuit, DynamicCircuitMorphogenesis, SPSAOptimizer

engine = DynamicCircuitMorphogenesis(
    max_operations=128,
    max_evaluations=101,
    complexity_penalty=1e-4,
)

def loss(circuit, shots, seed):
    # Replace with a deterministic, seeded task-specific circuit objective.
    return sum(op.get("angle", 0.0) ** 2 for op in circuit.operations)

initial = Circuit(2, "seed").ry(0, 0.4).rz(1, -0.2)
searched = engine.search(initial, loss, generations=25, shots=128, seed=144)
refined = engine.optimize_parameters(
    Circuit(2, "seed").ry(0, 0.4).rz(1, -0.2),
    loss,
    optimizer=SPSAOptimizer(initial_shots=64, min_shots=32, max_shots=512),
    iterations=50,
    seed=144,
)
```

The optimizer reports completed/requested iterations, objective-evaluation count, total allocated shots, per-iteration shot budgets, aggregate-budget termination reason, seed, and explicit `EMULATION` provenance. A hard cumulative budget defaults to 10,000,000 shots and can be lowered by callers. Evaluation counts are not wall-clock or physical-energy measurements. Run `python -m unittest discover -s tests -v` to execute the SPSA and morphogenesis budget tests.

## Periodic tensor-gyroid circuit topology

The adaptive grammar now includes a periodic gyroid coupling topology. Its implicit field is the same triply-periodic expression used by UnifiedField's tensor-gyroidial mesh planner:

    sin(2πx)cos(2πy) + sin(2πy)cos(2πz) + sin(2πz)cos(2πx)

The quantum bridge uses the normalized four-node design coordinates from `UnifiedField/QuantumLab/tensor-gyroidial-nodes.example.json`, computes wrapped 3-torus distances, combines spatial and gyroid-surface affinity (0.6/0.4), constructs a maximum-affinity spanning forest, then fills the remaining edge budget while enforcing a hard maximum degree of two. This avoids the hub-degree inflation that can occur when independently selected neighbor lists are unioned. The resulting deterministic undirected pairs are translated into CX or CZ circuit operations.

Public helpers are available from `quantum_bridge.gyroid` and package exports: `gyroid_field`, `toroidal_distance`, and `gyroid_couplings`. The 30-seed benchmark reports a gyroid-only validation-selected circuit alongside the best non-gyroid entangled circuit, product-only, fixed-circuit, raw-input MLP, and task-informed polynomial-logistic baselines. Gyroid and non-gyroid candidates are selected using validation data and compared on the same held-out test partition per seed.

This is a discrete graph-to-circuit mapping inspired by the tensor-gyroidial mesh planner. It is not a continuous minimal-surface solver, physical torus, physical device network, or proof that gyroid couplings are superior. Geometry-derived connectivity is an architectural hypothesis to be tested through held-out accuracy, circuit cost, runtime, and ablation. The original tensor-gyroidial planner remains PLAN_ONLY and its sample worker metadata does not imply live peers.
