# W6-7 — Pure NumPy Quantum Simulation Lab

An educational, local-first statevector simulator. Runtime dependency: **NumPy only**.
Tests use pytest. No network calls, telemetry, cloud service, accelerator, or quantum
hardware interface is included.

## Quick start

From the repository root:

```python
import numpy as np
from labs.quantum_numpy import Circuit, NoiseModel, StateVector

bell = Circuit(2).h(0).cnot(0, 1).run()
print(bell.probabilities())  # [0.5, 0.0, 0.0, 0.5]
print(bell.sample(1000, np.random.default_rng(7)))

noisy = Circuit(1).x(0).run(
    noise=NoiseModel(bit_flip=0.02, amplitude_damping=0.01),
    rng=np.random.default_rng(7),
)
```

Run tests with `python -m pytest labs/quantum_numpy/tests -q`.

## Conventions and implemented operations

- Qubit 0 is the least-significant bit; basis index is the integer represented by
  `|q[n-1] ... q[0]>`.
- Initial state is `|0...0>`; supplied amplitudes are normalized on construction.
- Single-qubit gates: X, Y, Z, H, S, T, RX, RY, RZ.
- Two-qubit gates: CNOT, CZ, SWAP.
- Measurement: computational-basis single-qubit collapse; sampling: repeated
  computational-basis shots from the state probability distribution.
- Noise: stochastic pure-state trajectories for bit flip, phase flip, depolarizing,
  and amplitude damping. Each configured channel is applied after each circuit
  operation to each touched qubit. This is a trajectory sampler, not a density
  matrix simulator; one noisy run is one sampled Kraus trajectory.

## Honest limits

- This is classical numerical simulation, **not quantum computation** and not a
  quantum device emulator. It cannot create quantum speedup or validate hardware.
- State storage is exponential: `2^n` complex128 amplitudes (about
  `16 * 2^n` bytes before NumPy overhead). Gates generally require additional
  temporary arrays. Memory becomes prohibitive quickly; practical limits depend
  on available RAM and circuit structure.
- The implementation is deliberately direct and has no tensor-network,
  stabilizer, GPU, distributed, pulse-level, or hardware backend.
- Sampling and noisy channels are pseudo-random Monte Carlo procedures. Reproducible
  results require passing a seeded `numpy.random.Generator`.
- Floating-point roundoff accumulates. This is a research/learning lab, not a
  certified numerical or cryptographic component.
- Noise probabilities are simplified independent per-gate/per-qubit models; real
  devices exhibit calibration drift, crosstalk, leakage, correlated noise, and
  measurement error not represented here.

## Validation scope

Tests compare state amplitudes or probabilities with analytic one- and two-qubit
results (normalization, rotations, Bell state, controlled phase, SWAP), and check
measurement reproducibility and deterministic limiting noise cases. Passing tests
does not establish large-system accuracy or physical hardware fidelity.
