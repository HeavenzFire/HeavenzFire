"""Seeded Aer noise experiments checked against analytic Bell-state parity."""
import unittest

try:
    from qiskit import QuantumCircuit, transpile
    from qiskit_aer import AerSimulator
    from qiskit_aer.noise import NoiseModel, amplitude_damping_error, pauli_error
except Exception as exc:  # Native Aer dependencies can be unavailable on some hosts.
    QuantumCircuit = AerSimulator = NoiseModel = None
    amplitude_damping_error = pauli_error = None
    _AER_IMPORT_ERROR = exc
else:
    _AER_IMPORT_ERROR = None


def _parity_correlation(counts):
    total = sum(counts.values())
    return sum((1 if key.replace(" ", "").count("1") % 2 == 0 else -1) * n
               for key, n in counts.items()) / total


@unittest.skipIf(AerSimulator is None, f"Qiskit Aer unavailable: {_AER_IMPORT_ERROR}")
class BellNoiseModelTests(unittest.TestCase):
    SHOTS = 50_000
    SEED = 20261209
    TOLERANCE = 0.015

    def _run_noisy_bell(self, error):
        noise = NoiseModel()
        noise.add_all_qubit_quantum_error(error, ["id"])
        backend = AerSimulator(noise_model=noise)
        circuit = QuantumCircuit(2, 2)
        circuit.h(0)
        circuit.cx(0, 1)
        # Identity gates are deliberate noise-injection points after Bell preparation.
        circuit.id(0)
        circuit.id(1)
        circuit.measure([0, 1], [0, 1])
        compiled = transpile(circuit, backend, optimization_level=0, seed_transpiler=self.SEED)
        result = backend.run(compiled, shots=self.SHOTS, seed_simulator=self.SEED).result()
        counts = result.get_counts()
        self.assertEqual(sum(counts.values()), self.SHOTS)
        return _parity_correlation(counts)

    def test_bit_flip_decoherence_matches_analytic_parity(self):
        p = 0.10
        error = pauli_error([("X", p), ("I", 1.0 - p)])
        observed = self._run_noisy_bell(error)
        expected = (1.0 - 2.0 * p) ** 2
        self.assertAlmostEqual(observed, expected, delta=self.TOLERANCE)

    def test_amplitude_damping_matches_analytic_parity(self):
        gamma = 0.20
        error = amplitude_damping_error(gamma)
        observed = self._run_noisy_bell(error)
        # For |Phi+>, independent damping on both qubits gives:
        # P(even)-P(odd) = 1 - 2*gamma + 2*gamma**2.
        expected = 1.0 - 2.0 * gamma + 2.0 * gamma**2
        self.assertAlmostEqual(observed, expected, delta=self.TOLERANCE)


if __name__ == "__main__":
    unittest.main()
