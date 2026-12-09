"""Run reproducible Bell-state noise emulation and write raw-count evidence."""
from __future__ import annotations
import json
from pathlib import Path
from qiskit import QuantumCircuit, __version__ as qiskit_version, transpile
from qiskit_aer import AerSimulator, __version__ as aer_version
from qiskit_aer.noise import NoiseModel, amplitude_damping_error, pauli_error

SHOTS = 50_000
SEED = 20261209
TOLERANCE = 0.015


def parity(counts):
    total = sum(counts.values())
    return sum((1 if key.replace(" ", "").count("1") % 2 == 0 else -1) * n
               for key, n in counts.items()) / total


def run(label, error, expected, equation):
    noise = NoiseModel()
    noise.add_all_qubit_quantum_error(error, ["id"])
    backend = AerSimulator(noise_model=noise, max_parallel_threads=1)
    circuit = QuantumCircuit(2, 2)
    circuit.h(0)
    circuit.cx(0, 1)
    circuit.id(0)
    circuit.id(1)
    circuit.measure([0, 1], [0, 1])
    compiled = transpile(circuit, backend, optimization_level=0, seed_transpiler=SEED)
    counts = backend.run(compiled, shots=SHOTS, seed_simulator=SEED).result().get_counts()
    observed = parity(counts)
    return {
        "experiment": label, "shots": SHOTS, "seed": SEED,
        "analytic_prediction": expected, "observed_parity_correlation": observed,
        "absolute_error": abs(observed - expected), "tolerance": TOLERANCE,
        "passed": abs(observed - expected) <= TOLERANCE,
        "analytic_model": equation, "raw_counts": dict(sorted(counts.items())),
        "hardware_execution": False, "execution_kind": "EMULATION",
        "backend": "Qiskit Aer local circuit emulation",
    }


p, gamma = 0.10, 0.20
results = [
    run("independent_bit_flip", pauli_error([("X", p), ("I", 1-p)]),
        (1-2*p)**2, "E_ZZ=(1-2p)^2; independent X errors on both Bell qubits"),
    run("independent_amplitude_damping", amplitude_damping_error(gamma),
        1-2*gamma+2*gamma**2,
        "E_ZZ=1-2*gamma+2*gamma**2; independent amplitude damping on both Bell qubits"),
]
report = {
    "schema": "heavenzfire.quantum-emulation.noise-report.v1",
    "backend": "Qiskit Aer local emulator",
    "qiskit_version": qiskit_version, "qiskit_aer_version": aer_version,
    "shots_per_experiment": SHOTS, "seed": SEED,
    "bell_state": "(|00>+|11>)/sqrt(2)", "hardware_execution": False,
    "results": results, "all_passed": all(item["passed"] for item in results),
}
out = Path(__file__).resolve().parents[1] / "reports" / "bell-noise-emulation-report.json"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
print(json.dumps(report, indent=2, sort_keys=True))
if not report["all_passed"]:
    raise SystemExit(1)
