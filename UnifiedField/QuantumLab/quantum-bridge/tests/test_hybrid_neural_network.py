import unittest

from quantum_bridge import HybridQuantumNeuralNetwork


class HybridQuantumNeuralNetworkTests(unittest.TestCase):
    def test_backprop_and_parameter_shift_reduce_loss(self):
        samples = [[x] for x in (0.0, 0.3, 0.6, 0.9, 1.2, 1.5)]
        labels = [0, 0, 0, 1, 1, 1]
        model = HybridQuantumNeuralNetwork(
            num_features=1, hidden_units=4, depth=1, seed=2026
        )
        initial_loss = model.loss(samples, labels)
        history = model.fit(samples, labels, epochs=160, learning_rate=0.25)
        final_loss = model.loss(samples, labels)
        self.assertLess(final_loss, initial_loss * 0.7)
        self.assertLess(history[-1], history[0])
        self.assertEqual(model.to_dict()["gradient_method"],
                         "classical-backpropagation+parameter-shift")
        self.assertEqual(model.to_dict()["execution_kind"], "EMULATION")
        self.assertFalse(model.to_dict()["hardware_execution"])
        self.assertGreaterEqual(sum(model.predict(x) == y
                                     for x, y in zip(samples, labels)), 5)

    def test_invalid_hidden_layer_size_is_rejected(self):
        with self.assertRaises(ValueError):
            HybridQuantumNeuralNetwork(num_features=2, hidden_units=0)


if __name__ == "__main__":
    unittest.main()
