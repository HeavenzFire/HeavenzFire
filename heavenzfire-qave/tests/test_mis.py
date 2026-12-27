import unittest,numpy as np
from exact_mis import solve as exact
from numpy_mis import solve as heuristic
from verify import verify_solution,exhaustive_alpha

class Tests(unittest.TestCase):
 def test_path_graph_optimum(self):
  a=np.zeros((4,4),dtype=np.uint8)
  for i in range(3): a[i,i+1]=a[i+1,i]=1
  r=exact(a); self.assertEqual(r["size"],2); self.assertTrue(r["certified_optimum"]); self.assertTrue(verify_solution(a,r["vertices"]))
 def test_complete_graph(self): self.assertEqual(exact(np.ones((6,6),dtype=np.uint8)-np.eye(6,dtype=np.uint8))["size"],1)
 def test_empty_graph(self): self.assertEqual(exact(np.zeros((8,8),dtype=np.uint8))["size"],8)
 def test_heuristic_feasible_deterministic(self):
  a=np.array([[0,1,0],[1,0,1],[0,1,0]],dtype=np.uint8); self.assertEqual(heuristic(a,42),heuristic(a,42)); self.assertTrue(verify_solution(a,heuristic(a,42)["vertices"]))
 def test_reject_asymmetric(self):
  with self.assertRaises(ValueError): exact(np.array([[0,1],[0,0]],dtype=np.uint8))
 def test_exhaustive_independent_crosscheck(self):
  a=np.array([[0,1,0,0],[1,0,1,0],[0,1,0,1],[0,0,1,0]],dtype=np.uint8)
  self.assertEqual(exhaustive_alpha(a),exact(a)["size"])
 def test_exhaustive_verifier_bound(self):
  with self.assertRaises(ValueError): exhaustive_alpha(np.zeros((21,21),dtype=np.uint8))
if __name__=="__main__": unittest.main()
