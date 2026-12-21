import unittest
import numpy as np
from pilot import make_patterns, make_mask, hebbian_weights, weighted_degree_preserving, edge_shuffle, permute_labels, evolve, make_controls

class PilotTests(unittest.TestCase):
    def test_patterns_are_balanced_and_deterministic(self):
        a=make_patterns(7); b=make_patterns(7)
        self.assertTrue(np.array_equal(a,b))
        self.assertTrue(np.all((a==1).sum(axis=1)==128))
    def test_cycle_plus_16_has_272_unique_directed_edges(self):
        e=make_mask(20261221)
        self.assertEqual(len(e),272); self.assertEqual(len(set(e)),272)
        self.assertTrue(all((i,(i+1)%256) in set(e) for i in range(256)))
    def test_symmetric_ring_variant_is_bidirectional(self):
        e=set(make_mask(20261221,symmetric_chords=True))
        self.assertEqual(len(e),544)
        self.assertTrue(all(((i+1)%256,i) in e for i in range(256)))

    def test_degree_rewire_preserves_in_out_degrees(self):
        e=make_mask(5); w=hebbian_weights(make_patterns(5),e); r,rw,_=weighted_degree_preserving(e,w,9)
        def sig(es):
            return (np.bincount([u for u,v in es],minlength=256).tolist(),np.bincount([v for u,v in es],minlength=256).tolist())
        self.assertEqual(sig(e),sig(r))
        self.assertEqual(sorted(w.tolist()),sorted(rw.tolist()))
    def test_edge_shuffle_preserves_count(self):
        e=make_mask(4); self.assertEqual(len(edge_shuffle(e,9)),len(e))
    def test_label_permutation_preserves_edge_count(self):
        e=make_mask(4); self.assertEqual(len(permute_labels(e,9)),len(e))
    def test_all_control_weight_marginals_and_edge_counts(self):
        patterns=make_patterns(11); edges=make_mask(11); weights=hebbian_weights(patterns,edges)
        controls=make_controls(patterns,edges,weights,77)
        for name,(ce,cw,meta) in controls.items():
            self.assertEqual(len(ce),len(edges),name)
            if name in ('degree_preserving_rewire','edge_shuffle','weight_shuffle','same_density_random_mask'):
                self.assertEqual(sorted(weights.tolist()),sorted(cw.tolist()),name)
        self.assertEqual(controls['degree_preserving_rewire'][2]['successful_swaps'],3*len(edges))

    def test_retention_is_fraction_and_deterministic(self):
        p=make_patterns(4)[0]; e=make_mask(4); w=hebbian_weights(make_patterns(4),e)
        a=evolve(p,e,w,44); b=evolve(p,e,w,44)
        self.assertEqual(a,b); self.assertGreaterEqual(a,0); self.assertLessEqual(a,1)

if __name__=='__main__': unittest.main()
