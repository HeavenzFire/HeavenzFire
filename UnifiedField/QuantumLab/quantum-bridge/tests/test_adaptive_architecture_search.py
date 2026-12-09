import unittest
from quantum_bridge.adaptive import build_candidate, circuit_features, search_architectures
from quantum_bridge.core import simulate_statevector

class AdaptiveArchitectureTests(unittest.TestCase):
    def test_candidate_circuit_is_normalized_and_features_are_finite(self):
        circuit = build_candidate(4, 2, "ring", "CZ", seed=2026)
        state = simulate_statevector(circuit)
        self.assertAlmostEqual(sum(abs(a)**2 for a in state), 1.0)
        values = circuit_features([0.1, -0.2, 0.1, -0.2], circuit)
        self.assertEqual(len(values), 10)
        self.assertTrue(all(abs(x) <= 1.0000001 for x in values))

    def test_search_is_deterministic_and_selects_from_bounded_grammar(self):
        train_x = [[a,b,a,b] for a,b in ((-1,-1),(-1,1),(1,-1),(1,1),(-.5,-.8),(.5,.8))]
        train_y = [1,0,0,1,1,1]
        first, candidates = search_architectures(train_x, train_y, train_x, train_y, seed=9)
        second, _ = search_architectures(train_x, train_y, train_x, train_y, seed=9)
        self.assertEqual(len(candidates), 24)
        self.assertEqual(first["circuit"].to_dict(), second["circuit"].to_dict())
        self.assertIn(first["topology"], {"chain","ring","alternating","gyroid"})

    def test_invalid_grammar_is_rejected(self):
        with self.assertRaises(ValueError):
            build_candidate(4, 1, "unknown", "CX")

if __name__ == "__main__":
    unittest.main()
