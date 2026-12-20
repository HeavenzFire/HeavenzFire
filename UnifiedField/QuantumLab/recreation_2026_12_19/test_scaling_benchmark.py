import unittest
from benchmark_scaling import make_instance,energy,ternary_gate,exact_statevector_qaoa,classical_baseline,classical_exact_enumeration,run_scaling
class ScalingTests(unittest.TestCase):
    def test_three_families_and_n8_to24(self):
        for f in ("council_consensus","topology_mapping","parameter_search"):
            for n in (8,12,16,20,24): self.assertEqual(make_instance(f,n,7).n,n)
    def test_seeded_problem_is_deterministic(self):
        self.assertEqual(make_instance("topology_mapping",12,9).qubo,make_instance("topology_mapping",12,9).qubo)
    def test_ternary_gate(self):
        self.assertEqual((ternary_gate(1,2),ternary_gate(2,1),ternary_gate(1,1)),(1,-1,0))
        self.assertEqual(ternary_gate(1+1e-13,1),0)
    def test_binary_state_validation(self):
        with self.assertRaises(ValueError): energy(make_instance("council_consensus",8,1).qubo,(0,2,0,0,0,0,0,0))
    def test_exact_statevector_dimension_parameters(self):
        q=exact_statevector_qaoa(make_instance("parameter_search",8,3),shots=64,seed=5)
        self.assertEqual(q["statevector_dimension"],256); self.assertEqual(q["parameter_count"],2)
        self.assertEqual(q["statevector_objective_evaluations"],256); self.assertFalse(q["quantum_hardware"])
    def test_statevector_sampling_reproducible(self):
        x=make_instance("council_consensus",8,4)
        a=exact_statevector_qaoa(x,shots=128,seed=17); b=exact_statevector_qaoa(x,shots=128,seed=17)
        self.assertEqual((a["best_sample_energy"],a["best_sample_state"]),(b["best_sample_energy"],b["best_sample_state"]))
    def test_classical_baseline_reproducible_and_bounded(self):
        x=make_instance("topology_mapping",8,5)
        for budget,restarts in ((17,4),(65,4),(256,4),(257,8)):
            a=classical_baseline(x,seed=19,evaluations=budget,restarts=restarts)
            b=classical_baseline(x,seed=19,evaluations=budget,restarts=restarts)
            self.assertEqual((a["objective_evaluations"],a["best_energy"]),(b["objective_evaluations"],b["best_energy"]))
            self.assertGreater(a["objective_evaluations"],0)
            self.assertLessEqual(a["objective_evaluations"],budget)
    def test_exact_classical_oracle_is_no_worse_than_heuristic(self):
        x=make_instance("parameter_search",8,31)
        oracle=classical_exact_enumeration(x)
        heuristic=classical_baseline(x,seed=31,evaluations=128,restarts=4)
        self.assertEqual(oracle["objective_evaluations"],256)
        self.assertLessEqual(oracle["best_energy"],heuristic["best_energy"]+1e-12)
    def test_scaling_smoke_returns_three_families(self):
        rows=run_scaling(sizes=(8,),seeds=(11,),shots=32,classical_evaluations=64)
        self.assertEqual(len(rows),3); self.assertTrue(all(not r["advantage_claim"] and "classical_exact" in r for r in rows))
    def test_size_limit(self):
        with self.assertRaises(ValueError): make_instance("parameter_search",25,1)
    def test_shot_limit(self):
        with self.assertRaises(ValueError): exact_statevector_qaoa(make_instance("council_consensus",8,1),shots=0)
if __name__=="__main__": unittest.main()
