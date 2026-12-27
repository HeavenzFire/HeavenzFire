# W7-3 — Surface-code simulation and hybrid optimization

## Scope
A local, NumPy-only research module containing:
- A nine-data-qubit rotated planar CSS surface-code patch (distance 3).
- Perfect-syndrome, minimum-weight lookup correction for independent X and Z Pauli errors.
- A small exact-statevector QAOA MaxCut loop using SPSA.
- A VQE loop for diagonal Ising Hamiltonians with a single RY layer and listed CNOT entanglers.

Run offline from the repository root:

\`\`\`bash
python -m unittest UnifiedField.QuantumLab.quantum.research.w7_3_hybrid.test_hybrid -v
\`\`\`

Requires Python 3.10+ and NumPy. No cloud service, telemetry, external provider, or quantum device is called.

## Correctness model and limits
The surface-code implementation is an educational distance-3 patch with perfect stabilizer readout and an exhaustive minimum-weight syndrome lookup. It injects independent data-qubit X and Z errors; it does **not** model measurement faults, circuit-level gate faults, leakage, correlated noise, repeated syndrome rounds, real-time decoding, lattice surgery, logical gate implementation, or a scalable matching decoder. The reported logical failure rates are therefore conditional on this simplified noise model and must not be compared directly with hardware results.

QAOA uses a classical exact statevector and SPSA parameter updates. VQE uses a classical exact statevector, a single-layer product RY preparation followed by specified CNOTs, and parameter-shift gradients with backtracking. These routines are bounded to at most 12 qubits and are intended for correctness/research experiments, not quantum advantage, production optimization, or hardware execution. QAOA results depend on graph, depth, initialization, seed, and finite optimization budget; VQE is limited by the stated ansatz and may converge to a local optimum.

All outputs explicitly state \`numpy_statevector_simulation\` and \`physical_qubits: false\`. NumPy is the only runtime dependency.
