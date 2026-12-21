import unittest
from graph_metrics import (
    audit_control_match, degree_preserving_rewire, degree_signature, edge_shuffle, label_shuffle,
    weighted_degree_preserving_rewire, weighted_edge_shuffle,
    build_transition_counts, full_transition_edges, markov_transition_probabilities, sparse_top_k_edges,
    random_phase_permutation, recurrent_components, retention_metrics,
    rotate_phases, simple_cycles,
)

class GraphMetricTests(unittest.TestCase):
    def setUp(self):
        self.nodes = list(range(6))
        self.edges = {(0,1),(1,2),(2,0),(2,3),(3,4),(4,3),(4,5)}
    def test_transition_counts_and_full_threshold(self):
        counts=build_transition_counts([0,1,0,2,0,1,0,3])
        self.assertEqual(counts[(0,1)],2)
        self.assertEqual(full_transition_edges(counts,2),{(0,1),(1,0)})
    def test_markov_mle_and_dirichlet_rows_normalize(self):
        trace=[0,1,0,2,0,1,0,3]
        mle=markov_transition_probabilities(trace,[0,1,2,3],alpha=0.0)
        smooth=markov_transition_probabilities(trace,[0,1,2,3],alpha=0.5)
        self.assertAlmostEqual(sum(v for (u,_),v in mle.items() if u==0),1.0)
        self.assertAlmostEqual(sum(v for (u,_),v in smooth.items() if u==0),1.0)
        self.assertEqual(len(smooth),16)
        self.assertNotIn((3,0),mle)
    def test_sparse_top_k_uses_count_then_destination_tiebreak(self):
        counts={(0,2):3,(0,1):3,(0,3):1,(1,2):2}
        self.assertEqual(sparse_top_k_edges(counts,1),{(0,1),(1,2)})
    def test_recurrent_sccs_exclude_transient_tail(self):
        self.assertEqual(recurrent_components(self.nodes,self.edges),[(0,1,2),(3,4)])
    def test_scc_handles_more_than_python_recursion_depth(self):
        nodes=list(range(1500))
        chain={(i,i+1) for i in range(1499)}
        self.assertEqual(recurrent_components(nodes,chain),[])
    def test_cycle_enumeration_is_canonical(self):
        self.assertEqual(simple_cycles(self.edges),{(0,1,2),(3,4)})
    def test_identity_recovery_has_unit_retention(self):
        m=retention_metrics(self.nodes,self.edges,self.edges)
        self.assertEqual(m["attractor_topology_retention"],1.0); self.assertEqual(m["cycle_retention"],1.0)
    def test_removed_cycle_edges_reduce_both_metrics(self):
        m=retention_metrics(self.nodes,self.edges,self.edges-{(1,2),(4,3)})
        self.assertLess(m["attractor_topology_retention"],1.0); self.assertLess(m["cycle_retention"],1.0)
    def test_degree_preserving_rewire_keeps_each_in_out_degree(self):
        r=degree_preserving_rewire(self.nodes,self.edges,2,41)
        self.assertEqual(degree_signature(self.nodes,r),degree_signature(self.nodes,self.edges))
    def test_control_audit_reports_unavailable_weight_and_spectrum_checks(self):
        audit=audit_control_match(self.nodes,self.edges,self.edges)
        self.assertTrue(audit["matched_for_requested_structural_constraints"])
        self.assertIsNone(audit["weight_distribution_match"])
        self.assertIsNone(audit["adjacency_spectrum_match"])
    def test_weighted_controls_preserve_weight_marginal(self):
        weighted={(0,1):.2,(1,2):.3,(2,0):.4,(2,3):.5,(3,4):.6,(4,3):.7,(4,5):.8}
        rewired=weighted_degree_preserving_rewire(self.nodes,weighted,2,41)
        self.assertEqual(sorted(weighted.values()),sorted(rewired.values()))
        self.assertNotEqual(set(weighted),set(rewired))
        self.assertEqual(degree_signature(self.nodes,set(weighted)),degree_signature(self.nodes,set(rewired)))
        shuffled=weighted_edge_shuffle(self.nodes,weighted,17)
        self.assertEqual(sorted(weighted.values()),sorted(shuffled.values()))
    def test_weight_and_spectrum_audit_on_identity_graph(self):
        weighted={(0,1):.2,(1,2):.3,(2,0):.4,(2,3):.5,(3,4):.6,(4,3):.7,(4,5):.8}
        audit=audit_control_match(self.nodes,set(weighted),set(weighted),
            reference_weights=weighted,control_weights=weighted,
            require_weight_distribution=True,require_spectrum=True)
        self.assertTrue(audit["matched_for_requested_structural_constraints"])
        self.assertTrue(audit["weight_distribution_match"])
        self.assertTrue(audit["adjacency_spectrum_match"])
    def test_spectral_audit_rejects_different_spectrum(self):
        reference={(0,1),(1,0)}
        control={(0,1),(1,2)}
        audit=audit_control_match([0,1,2],reference,control,
            require_degree=False,require_cycle_histogram=False,require_spectrum=True)
        self.assertFalse(audit["adjacency_spectrum_match"])
        self.assertGreater(audit["adjacency_spectrum_relative_distance"],1e-3)
    def test_weight_audit_rejects_different_weight_marginal(self):
        weighted={(0,1):.2,(1,2):.3}
        changed={(0,1):.2,(1,2):.9}
        audit=audit_control_match([0,1,2],set(weighted),set(changed),
            reference_weights=weighted,control_weights=changed,require_weight_distribution=True)
        self.assertFalse(audit["weight_distribution_match"])
        self.assertFalse(audit["matched_for_requested_structural_constraints"])
    def test_edge_shuffle_preserves_edge_count(self):
        self.assertEqual(len(edge_shuffle(self.nodes,self.edges,17)),len(self.edges))
    def test_label_shuffle_preserves_edge_count(self):
        self.assertEqual(len(label_shuffle(self.nodes,self.edges,9)),len(self.edges))
    def test_common_phase_rotation_preserves_pairwise_differences(self):
        phases={"a":.2,"b":1.1,"c":2.4}; r=rotate_phases(phases,.7)
        for x,y in (("a","b"),("b","c")):
            before=(phases[y]-phases[x])%(2*3.141592653589793); after=(r[y]-r[x])%(2*3.141592653589793)
            self.assertAlmostEqual(before,after)
    def test_phase_permutation_preserves_marginal(self):
        p={"a":.2,"b":1.1,"c":2.4}; self.assertEqual(sorted(p.values()),sorted(random_phase_permutation(p,13).values()))
    def test_empty_baseline_rejected(self):
        with self.assertRaises(ValueError): retention_metrics(self.nodes,[],self.edges)

if __name__ == "__main__": unittest.main()
