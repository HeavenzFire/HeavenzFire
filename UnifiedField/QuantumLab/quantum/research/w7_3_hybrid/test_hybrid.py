import unittest

import numpy as np

from .hybrid import RotatedSurfaceCodeD3, qaoa_maxcut, vqe_ising


class SurfaceCodeTests(unittest.TestCase):
    def setUp(self):
        self.code = RotatedSurfaceCodeD3()

    def test_css_checks_commute(self):
        for x_check in self.code.x_checks:
            for z_check in self.code.z_checks:
                self.assertEqual(len(set(x_check) & set(z_check)) % 2, 0)

    def test_all_single_qubit_x_and_z_errors_correct(self):
        for qubit in range(9):
            x_residual, _ = self.code.correct_x([qubit])
            z_residual, _ = self.code.correct_z([qubit])
            self.assertEqual(sum(q in x_residual for q in self.code.logical_z) % 2, 0)
            self.assertEqual(sum(q in z_residual for q in self.code.logical_x) % 2, 0)
            for check in self.code.z_checks:
                self.assertEqual(sum(q in x_residual for q in check) % 2, 0)
            for check in self.code.x_checks:
                self.assertEqual(sum(q in z_residual for q in check) % 2, 0)

    def test_no_error_and_deterministic_monte_carlo(self):
        result = self.code.run_monte_carlo(0.0, trials=100, seed=5)
        self.assertEqual(result.x_logical_failures, 0)
        self.assertEqual(result.z_logical_failures, 0)
        a = self.code.run_monte_carlo(0.08, trials=200, seed=23)
        b = self.code.run_monte_carlo(0.08, trials=200, seed=23)
        self.assertEqual(a, b)

    def test_rate_validation(self):
        with self.assertRaises(ValueError):
            self.code.run_monte_carlo(1.1)


class HybridOptimizationTests(unittest.TestCase):
    def test_qaoa_two_node_single_edge(self):
        result = qaoa_maxcut(2, [(0, 1)], layers=1, steps=350, seed=11)
        self.assertEqual(result["execution_mode"], "numpy_statevector_simulation")
        self.assertFalse(result["physical_qubits"])
        self.assertGreaterEqual(result["best_expected_cut"], 0.5)
        self.assertLessEqual(result["best_expected_cut"], 1.0 + 1e-10)
        self.assertAlmostEqual(result["approximation_ratio"], result["best_expected_cut"])

    def test_vqe_energy_does_not_increase(self):
        result = vqe_ising(2, [0.0, 0.0], [(0, 1, 1.0)], steps=250, seed=19)
        self.assertLessEqual(result["best_energy"], result["initial_energy"] + 1e-10)
        self.assertFalse(result["physical_qubits"])
        self.assertTrue(np.isfinite(result["best_energy"]))

    def test_invalid_graph_rejected(self):
        with self.assertRaises(ValueError):
            qaoa_maxcut(2, [(0, 2)])

    def test_invalid_vqe_fields_rejected(self):
        with self.assertRaises(ValueError):
            vqe_ising(2, [1.0], [])


if __name__ == "__main__":
    unittest.main()
