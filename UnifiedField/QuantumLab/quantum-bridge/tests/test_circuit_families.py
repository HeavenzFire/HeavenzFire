import unittest

from quantum_bridge import (
    HybridQuantumClassifier,
    QuantumBridge,
    hardware_efficient_circuit,
    qaoa_maxcut_circuit,
    qft_circuit,
    simulate_statevector,
)


class CircuitFamilyTests(unittest.TestCase):
    def test_hardware_efficient_ansatz_is_normalized(self):
        circuit = hardware_efficient_circuit(
            3,
            [[0.1, 0.2, 0.3, 0.4, 0.5, 0.6], [0.7, 0.8, 0.9, 1.0, 1.1, 1.2]],
            circular_entanglement=True,
        )
        self.assertEqual(circuit.name, "hardware-efficient-ansatz")
        self.assertAlmostEqual(sum(abs(a) ** 2 for a in simulate_statevector(circuit)), 1.0)
        self.assertEqual(sum(op["gate"] == "CX" for op in circuit.operations), 6)

    def test_qaoa_maxcut_circuit_is_normalized(self):
        circuit = qaoa_maxcut_circuit(
            3, [(0, 1), (1, 2), (0, 2)], [0.31], [0.22]
        )
        self.assertEqual(circuit.name, "qaoa-maxcut")
        self.assertAlmostEqual(sum(abs(a) ** 2 for a in simulate_statevector(circuit)), 1.0)
        self.assertEqual(sum(op["gate"] == "CX" for op in circuit.operations), 6)

    def test_circuit_builders_reject_invalid_parameters(self):
        with self.assertRaises(ValueError):
            hardware_efficient_circuit(2, [[0.1, 0.2]])
        with self.assertRaises(ValueError):
            qaoa_maxcut_circuit(2, [(0, 1)], [0.2], [])
        with self.assertRaises(ValueError):
            qaoa_maxcut_circuit(2, [(0, 2)], [0.2], [0.1])


    def test_new_circuit_families_execute_on_qiskit_aer(self):
        bridge = QuantumBridge()
        aer = next((item for item in bridge.health()["backends"]
                    if item["name"] == "qiskit-aer"), None)
        if aer is None or not aer["available"]:
            self.skipTest("Optional Qiskit Aer runtime is not available")
        circuits = [
            hardware_efficient_circuit(3, [[0.1, 0.2, 0.3, 0.4, 0.5, 0.6]]),
            qaoa_maxcut_circuit(3, [(0, 1), (1, 2), (0, 2)], [0.31], [0.22]),
            qft_circuit(3),
        ]
        for circuit in circuits:
            result = bridge.execute(circuit, backend="qiskit-aer", shots=1024, seed=2026)
            self.assertEqual(sum(result["counts"].values()), 1024)
            self.assertEqual(result["execution_kind"], "EMULATION")
            self.assertFalse(result["hardware_execution"])


    def test_qft_is_uniform_on_zero_and_inverse_roundtrips(self):
        from quantum_bridge import Circuit
        forward = qft_circuit(3)
        state = simulate_statevector(forward)
        for amplitude in state:
            self.assertAlmostEqual(abs(amplitude) ** 2, 1.0 / 8.0, places=10)

        combined = Circuit(3, "qft-roundtrip")
        for operation in forward.operations + qft_circuit(3, inverse=True).operations:
            if operation["gate"] == "H":
                combined.h(operation["target"])
            elif operation["gate"] == "RZ":
                combined.rz(operation["target"], operation["angle"])
            elif operation["gate"] == "CX":
                combined.cx(operation["control"], operation["target"])
        restored = simulate_statevector(combined)
        self.assertAlmostEqual(abs(restored[0]), 1.0, places=10)
        self.assertTrue(all(abs(value) < 1e-10 for value in restored[1:]))


class HybridClassifierTests(unittest.TestCase):
    def test_parameter_shift_hybrid_classifier_learns_monotonic_boundary(self):
        samples = [[x] for x in (0.0, 0.3, 0.6, 0.9, 1.2, 1.5)]
        labels = [0, 0, 0, 1, 1, 1]
        model = HybridQuantumClassifier(num_features=1, depth=1, seed=2026)
        before = model.loss(samples, labels)
        history = model.fit(samples, labels, epochs=120, learning_rate=0.2)
        after = model.loss(samples, labels)
        self.assertLess(after, before * 0.65)
        self.assertLess(history[-1], history[0])
        self.assertEqual(model.to_dict()["gradient_method"], "parameter-shift")
        self.assertEqual(model.to_dict()["execution_kind"], "EMULATION")
        self.assertFalse(model.to_dict()["hardware_execution"])
        self.assertEqual(model.training_steps, 120)

    def test_classifier_validates_shapes_and_labels(self):
        model = HybridQuantumClassifier(2)
        with self.assertRaises(ValueError):
            model.predict_proba([0.1])
        with self.assertRaises(ValueError):
            model.fit([[0.1, 0.2]], [2])


if __name__ == "__main__":
    unittest.main()
