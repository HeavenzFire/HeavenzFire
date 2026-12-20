import unittest
from benchmark import (benchmark_instances, classical_local_search, energy,
                       exhaustive_oracle, quantum_inspired_annealing_emulation,
                       run_comparison)

class BenchmarkDesignTests(unittest.TestCase):
    def test_four_requested_domains_present(self):
        self.assertEqual({x.domain for x in benchmark_instances()},
                         {"council consensus", "ledger recovery", "PBPK parameter search", "topology mapping"})

    def test_instance_parameters_counted(self):
        for item in benchmark_instances():
            self.assertGreater(item.variables, 0)
            self.assertGreater(len(item.qubo), 0)
            self.assertTrue(all(i <= j and 0 <= i < item.variables and j < item.variables for i,j in item.qubo))

    def test_energy_rejects_nonbinary_state(self):
        item = benchmark_instances()[0]
        with self.assertRaises(ValueError):
            energy(item.qubo, (0, 2) + (0,) * (item.variables - 2))

    def test_exact_oracle_is_no_worse_than_any_candidate(self):
        for item in benchmark_instances():
            oracle = exhaustive_oracle(item)
            classical = classical_local_search(item, seed=19, budget=256)
            emulated = quantum_inspired_annealing_emulation(item, seed=19, budget=256)
            self.assertLessEqual(oracle["energy"], classical["energy"] + 1e-12)
            self.assertLessEqual(oracle["energy"], emulated["energy"] + 1e-12)

    def test_classical_and_emulation_use_equal_evaluation_budgets(self):
        for item in benchmark_instances():
            a = classical_local_search(item, seed=3, budget=300)
            b = quantum_inspired_annealing_emulation(item, seed=3, budget=300)
            self.assertEqual(a["evaluations"], 300)
            self.assertEqual(b["evaluations"], 300)

    def test_emulation_is_deterministic_for_fixed_seed(self):
        item = benchmark_instances()[0]
        a = quantum_inspired_annealing_emulation(item, seed=44, budget=400)
        b = quantum_inspired_annealing_emulation(item, seed=44, budget=400)
        self.assertEqual((a["state"], a["energy"]), (b["state"], b["energy"]))

    def test_classical_baseline_is_deterministic_for_fixed_seed(self):
        item = benchmark_instances()[1]
        a = classical_local_search(item, seed=44, budget=400)
        b = classical_local_search(item, seed=44, budget=400)
        self.assertEqual((a["state"], a["energy"]), (b["state"], b["energy"]))

    def test_comparison_records_all_domains_and_no_claim(self):
        rows = run_comparison(seed=10, budget=128)
        self.assertEqual(len(rows), 4)
        self.assertTrue(all(row["quantum_advantage_claim"] is False for row in rows))
        self.assertTrue(all(row["evaluation_budget_each"] == 128 for row in rows))

    def test_annealing_parameter_validation(self):
        item = benchmark_instances()[0]
        with self.assertRaises(ValueError):
            quantum_inspired_annealing_emulation(item, seed=1, budget=2, replicas=4)

if __name__ == "__main__":
    unittest.main()
