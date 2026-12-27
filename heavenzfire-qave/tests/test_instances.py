import unittest,numpy as np
from gyroid_instances import generate_instance,verify_instance,gyroid_slice

class Tests(unittest.TestCase):
 def test_slice_formula(self):
  x=np.array([0.,.4]); y=np.array([.2,.8]); np.testing.assert_allclose(gyroid_slice(x,y),np.sin(x)*np.cos(y)+np.sin(y)+np.sin(x),atol=1e-14)
 def test_seed_reproducible(self):
  a,b=generate_instance(12,1),generate_instance(12,1); self.assertEqual(a,b)
 def test_seed_changes_manifest(self): self.assertNotEqual(generate_instance(8,0)["instance_sha256"],generate_instance(8,1)["instance_sha256"])
 def test_symmetric_diagonal_free(self):
  a=np.asarray(generate_instance(16,2)["adjacency"]); np.testing.assert_array_equal(a,a.T); self.assertEqual(int(np.diag(a).sum()),0)
 def test_hash_detects_mutation(self):
  a=generate_instance(8,0); self.assertTrue(verify_instance(a)); a["adjacency"][0][1]^=1; self.assertFalse(verify_instance(a))
if __name__=="__main__": unittest.main()
