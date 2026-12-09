"""Cross-check ideal statevector probabilities against sampled Qiskit Aer output."""
import unittest

from quantum_bridge import Circuit, QuantumBridge


class ProviderParityTests(unittest.TestCase):
    def test_aer_sampling_tracks_statevector_probabilities(self):
        bridge = QuantumBridge()
        providers = {item["name"]: item for item in bridge.health()["backends"]}
        aer = providers.get("qiskit-aer")
        if not aer or not aer["available"]:
            self.skipTest("Qiskit Aer runtime is unavailable")

        circuit = (
            Circuit(2, "provider-parity")
            .h(0)
            .ry(1, 0.61)
            .cx(0, 1)
            .rz(0, 0.27)
        )
        shots = 20_000
        ideal = bridge.execute(
            circuit, backend="statevector-simulator", shots=shots, seed=2026
        )
        sampled = bridge.execute(
            circuit, backend="qiskit-aer", shots=shots, seed=2026
        )

        self.assertEqual(sum(sampled["counts"].values()), shots)
        self.assertEqual(set(sampled["counts"]), set(ideal["probabilities"]))
        for bitstring, expected_probability in ideal["probabilities"].items():
            observed_probability = sampled["counts"].get(bitstring, 0) / shots
            self.assertLessEqual(
                abs(observed_probability - expected_probability),
                0.025,
                msg=(
                    f"{bitstring}: expected {expected_probability:.4f}, "
                    f"observed {observed_probability:.4f}"
                ),
            )
        self.assertFalse(ideal["hardware_execution"])
        self.assertFalse(sampled["hardware_execution"])


if __name__ == "__main__":
    unittest.main()
