import math, socket, sys, unittest
from pathlib import Path
from unittest.mock import patch
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from qaoa_mis import _cost_vector, statevector, solve_qaoa_simulator
from verify import verify_independent_set

class QAOAMISTests(unittest.TestCase):
    def test_cost_hamiltonian_rewards_independent_sets(self):
        graph = ((0,1,0),(1,0,1),(0,1,0))
        costs = _cost_vector(graph)
        self.assertEqual(float(costs[0b101]), 2.0)
        self.assertEqual(float(costs[0b011]), 0.0)
        for state in range(8):
            bits = [(state >> i) & 1 for i in range(3)]
            selected = [i for i, bit in enumerate(bits) if bit]
            if not verify_independent_set(graph, selected)["feasible"]:
                self.assertLess(float(costs[state]), 2.0)

    def test_statevector_normalization_and_probabilities(self):
        graph = ((0,1,0),(1,0,1),(0,1,0))
        state, probs, costs = statevector(graph, 0.31, 0.27)
        self.assertAlmostEqual(float(np.vdot(state, state).real), 1.0, places=12)
        self.assertAlmostEqual(float(probs.sum()), 1.0, places=12)
        self.assertEqual(len(costs), 8)

    def test_seeded_three_start_qaoa_is_deterministic(self):
        graph = ((0,1,0),(1,0,1),(0,1,0))
        kwargs = {"optimizer_seeds":[20261227,20261228,20261229],
                  "validation_seed":20270000,"shots":64,"max_evaluations":12}
        a = solve_qaoa_simulator(graph, **kwargs)
        b = solve_qaoa_simulator(graph, **kwargs)
        self.assertEqual(a, b)
        self.assertFalse(a["physical_qubits"])
        self.assertEqual(a["execution_mode"], "numpy_statevector_emulation")
        self.assertEqual(len(a["optimizer_starts"]), 3)
        self.assertLessEqual(a["objective_evaluations"], 36)
        self.assertEqual(len(a["raw_optimizer_measurements"]), a["objective_evaluations"])
        self.assertTrue(all(len(row["sampled_basis_states"]) == 64 for row in a["raw_optimizer_measurements"]))
        self.assertEqual(len(a["raw_validation_samples"]), 64)
        self.assertTrue(all(0 <= value < 8 for value in a["raw_validation_samples"]))
        if a["best_validation_feasible"]:
            self.assertTrue(verify_independent_set(graph, a["best_validation_selected"])["feasible"])
            self.assertEqual(a["best_validation_size"], len(a["best_validation_selected"]))
        self.assertGreaterEqual(a["parameters"][0], 0.0)
        self.assertLessEqual(a["parameters"][0], 2 * math.pi)
        self.assertGreaterEqual(a["parameters"][1], 0.0)
        self.assertLessEqual(a["parameters"][1], math.pi)

    def test_bounds_rejected(self):
        graph = ((0,1),(1,0))
        with self.assertRaises(ValueError):
            statevector(graph, math.inf, 0.2)
        with self.assertRaises(ValueError):
            solve_qaoa_simulator(graph, optimizer_seeds=[1,2], validation_seed=3)
        with self.assertRaises(ValueError):
            solve_qaoa_simulator(graph, optimizer_seeds=[1,2,3], validation_seed=3, max_evaluations=31)
        with self.assertRaises(ValueError):
            statevector(tuple(tuple(0 if i==j else 0 for j in range(21)) for i in range(21)), 0.2, 0.3)

    def test_qaoa_path_has_no_socket_egress(self):
        def blocked(*args, **kwargs):
            raise AssertionError("network connect attempted")
        graph = ((0,1),(1,0))
        with patch.object(socket.socket, "connect", blocked), patch.object(socket, "create_connection", blocked):
            result = solve_qaoa_simulator(graph, optimizer_seeds=[1,2,3], validation_seed=4,
                                          shots=16, max_evaluations=3)
            self.assertEqual(result["physical_qubits"], False)

if __name__ == "__main__":
    unittest.main()
