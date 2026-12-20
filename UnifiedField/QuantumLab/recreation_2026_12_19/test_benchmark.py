import unittest
from benchmark import (benchmark_instances, classical_local_search, classical_simulated_annealing, energy,
    exhaustive_oracle, quantum_inspired_annealing_emulation, run_comparison)

class BenchmarkDesignTests(unittest.TestCase):
    def test_four_requested_domains(self):
        self.assertEqual({x.domain for x in benchmark_instances()},
          {"council consensus","ledger recovery","PBPK parameter search","topology mapping"})
    def test_parameters_counted_and_indices_valid(self):
        for x in benchmark_instances():
            self.assertGreater(x.variables,0); self.assertGreater(len(x.qubo),0)
            self.assertTrue(all(i<=j and 0<=i<x.variables and j<x.variables for i,j in x.qubo))
    def test_energy_rejects_nonbinary(self):
        x=benchmark_instances()[0]
        with self.assertRaises(ValueError): energy(x.qubo,(0,2)+(0,)*(x.variables-2))
    def test_exact_oracle_dominates_heuristics(self):
        for x in benchmark_instances():
            optimum=exhaustive_oracle(x)["energy"]
            self.assertLessEqual(optimum,classical_local_search(x,seed=19,budget=256)["energy"]+1e-12)
            self.assertLessEqual(optimum,quantum_inspired_annealing_emulation(x,seed=19,budget=256)["energy"]+1e-12)
    def test_equal_heuristic_evaluation_budgets(self):
        for x in benchmark_instances():
            self.assertEqual(classical_local_search(x,seed=3,budget=300)["evaluations"],300)
            self.assertEqual(quantum_inspired_annealing_emulation(x,seed=3,budget=300)["evaluations"],300)
    def test_classical_simulated_annealing_uses_budget_and_repeats(self):
        x=benchmark_instances()[2]
        a=classical_simulated_annealing(x,seed=91,budget=333)
        b=classical_simulated_annealing(x,seed=91,budget=333)
        self.assertEqual(a["evaluations"],333)
        self.assertEqual((a["state"],a["energy"]),(b["state"],b["energy"]))
    def test_emulation_reproducible(self):
        x=benchmark_instances()[0]
        a=quantum_inspired_annealing_emulation(x,seed=44,budget=400)
        b=quantum_inspired_annealing_emulation(x,seed=44,budget=400)
        self.assertEqual((a["state"],a["energy"]),(b["state"],b["energy"]))
    def test_classical_baseline_reproducible(self):
        x=benchmark_instances()[1]
        a=classical_local_search(x,seed=44,budget=400); b=classical_local_search(x,seed=44,budget=400)
        self.assertEqual((a["state"],a["energy"]),(b["state"],b["energy"]))
    def test_comparison_records_all_domains_without_claim(self):
        rows=run_comparison(seed=10,budget=128)
        self.assertEqual(len(rows),4)
        self.assertTrue(all(not r["quantum_advantage_claim"] and r["evaluation_budget_each"]==128 for r in rows))
        self.assertTrue(all("best_classical_heuristic" in r and "exact_oracle" in r for r in rows))
    def test_invalid_annealing_parameters_rejected(self):
        with self.assertRaises(ValueError):
            quantum_inspired_annealing_emulation(benchmark_instances()[0],seed=1,budget=2,replicas=4)

if __name__=="__main__": unittest.main()
