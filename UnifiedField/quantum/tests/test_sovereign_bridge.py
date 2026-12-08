"""Acceptance tests for the real Qiskit Aer Sovereign Bridge."""
import json
import math
import unittest

from qiskit import QuantumCircuit
from qiskit.quantum_info import Statevector

from bridge.api import SovereignQuantumBridge


BELL_PREPARATION = {
    "qubits": 2,
    "operations": [
        {"gate": "h", "qubits": [0]},
        {"gate": "cx", "qubits": [0, 1]},
    ],
}


def correlation_from_counts(counts):
    total = sum(counts.values())
    return sum((1 if key[-1] == key[-2] else -1) * value for key, value in counts.items()) / total


class SovereignBridgeAcceptanceTests(unittest.TestCase):
    def setUp(self):
        self.bridge = SovereignQuantumBridge(seed=144)

    def test_backend_health_reports_real_local_simulator(self):
        health = self.bridge.health()
        self.assertEqual(health["status"], "ready")
        self.assertEqual(health["backend_type"], "local_simulator")
        self.assertFalse(health["physical_quantum_hardware"])
        self.assertIsNone(health["frequency_hz"])

    def test_bell_state_vector_is_normalized(self):
        circuit = QuantumCircuit(2)
        circuit.h(0)
        circuit.cx(0, 1)
        state = Statevector.from_instruction(circuit)
        self.assertAlmostEqual(float(sum(abs(a) ** 2 for a in state.data)), 1.0, places=12)

    def test_bell_correlations_in_z_and_x_bases(self):
        z_compiled = self.bridge.compile(BELL_PREPARATION)
        z_result = self.bridge.execute(z_compiled, shots=4096)
        z_counts = self.bridge.measure(z_result)
        self.assertEqual(sum(z_counts.values()), 4096)
        self.assertTrue(set(z_counts).issubset({"00", "11"}))
        e_zz = correlation_from_counts(z_counts)

        x_basis = {
            "qubits": 2,
            "operations": BELL_PREPARATION["operations"] + [
                {"gate": "h", "qubits": [0]},
                {"gate": "h", "qubits": [1]},
            ],
        }
        x_result = self.bridge.execute(self.bridge.compile(x_basis), shots=4096)
        x_counts = self.bridge.measure(x_result)
        self.assertTrue(set(x_counts).issubset({"00", "11"}))
        e_xx = correlation_from_counts(x_counts)

        # For |Phi+>, E(ZZ)=E(XX)=+1; this witness exceeds the separable bound 1.
        self.assertGreater(e_zz, 0.95)
        self.assertGreater(e_xx, 0.95)
        self.assertGreater(abs(e_zz) + abs(e_xx), 1.8)

    def test_chsh_bell_inequality_reaches_quantum_range(self):
        def measure(a_x_basis: bool, bob_ry_angle: float) -> float:
            operations = list(BELL_PREPARATION["operations"])
            if a_x_basis:
                operations.append({"gate": "h", "qubits": [0]})
            operations.append({"gate": "ry", "qubits": [1], "angle": bob_ry_angle})
            definition = {"qubits": 2, "operations": operations}
            result = self.bridge.execute(self.bridge.compile(definition), shots=8192)
            return correlation_from_counts(result["counts"])

        # A0=Z, A1=X; B0=(Z+X)/sqrt(2), B1=(Z-X)/sqrt(2).
        e00 = measure(False, -math.pi / 4)
        e01 = measure(False, math.pi / 4)
        e10 = measure(True, -math.pi / 4)
        e11 = measure(True, math.pi / 4)
        chsh_s = e00 + e01 + e10 - e11
        tsirelson_bound = 2.0 * math.sqrt(2.0)
        self.assertGreater(chsh_s, 2.6, msg=f"CHSH S={chsh_s}")
        # Finite-shot estimates can fluctuate slightly above the exact bound.
        self.assertLessEqual(chsh_s, tsirelson_bound + 0.05, msg=f"CHSH S={chsh_s}")
        self.assertGreaterEqual(chsh_s, 2.0)

    def test_seeded_simulation_is_reproducible(self):
        compiled = self.bridge.compile(BELL_PREPARATION)
        first = self.bridge.execute(compiled, shots=2048)
        second = self.bridge.execute(compiled, shots=2048)
        self.assertEqual(first["counts"], second["counts"])

    def test_shot_conservation_and_probability_normalization(self):
        result = self.bridge.execute(self.bridge.compile(BELL_PREPARATION), shots=1024)
        analysis = self.bridge.analyze(result["counts"])
        self.assertTrue(self.bridge.verify(analysis, expected_shots=1024))
        self.assertAlmostEqual(sum(analysis["probabilities"].values()), 1.0, places=12)
        self.assertTrue(math.isfinite(analysis["shannon_entropy_bits"]))

    def test_shannon_entropy_is_calculated_from_observed_counts(self):
        balanced = self.bridge.analyze({"00": 50, "11": 50})
        deterministic = self.bridge.analyze({"00": 100})
        biased = self.bridge.analyze({"00": 75, "11": 25})
        self.assertAlmostEqual(balanced["shannon_entropy_bits"], 1.0, places=12)
        self.assertAlmostEqual(deterministic["shannon_entropy_bits"], 0.0, places=12)
        self.assertAlmostEqual(biased["shannon_entropy_bits"], 0.8112781244591328, places=12)

    def test_compiled_metadata_is_json_serializable(self):
        compiled = self.bridge.compile(BELL_PREPARATION)
        serialized = json.dumps(compiled, sort_keys=True)
        self.assertIn(compiled["circuit_id"], serialized)
        self.assertNotIn("_compiled_circuit", compiled)

    def test_circuit_must_be_compiled_on_this_bridge_instance(self):
        compiled = self.bridge.compile(BELL_PREPARATION)
        other_bridge = SovereignQuantumBridge(seed=144)
        with self.assertRaises(ValueError):
            other_bridge.execute(compiled, shots=16)

    def test_circuit_fingerprint_and_attestation_are_stable(self):
        one = self.bridge.compile(BELL_PREPARATION)
        two = self.bridge.compile(BELL_PREPARATION)
        self.assertEqual(one["circuit_id"], two["circuit_id"])
        record = {"circuit_id": one["circuit_id"], "counts": {"00": 10, "11": 10}}
        digest = self.bridge.attest(record)
        self.assertEqual(len(digest), 64)
        self.assertEqual(record["provenance_hash"], digest)

    def test_invalid_circuits_and_shot_counts_are_rejected(self):
        for definition in (
            {"qubits": 0, "operations": []},
            {"qubits": 2, "operations": [{"gate": "h", "qubits": [2]}]},
            {"qubits": 2, "operations": [{"gate": "not-a-gate", "qubits": [0]}]},
            {"qubits": 2, "operations": [{"gate": "cx", "qubits": [1, 1]}]},
        ):
            with self.subTest(definition=definition):
                with self.assertRaises((TypeError, ValueError)):
                    self.bridge.compile(definition)
        compiled = self.bridge.compile(BELL_PREPARATION)
        for shots in (0, -1, True, 1.5):
            with self.subTest(shots=shots):
                with self.assertRaises(ValueError):
                    self.bridge.execute(compiled, shots=shots)


if __name__ == "__main__":
    unittest.main()
