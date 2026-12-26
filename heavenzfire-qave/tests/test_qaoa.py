import unittest,numpy as np
from qaoa_mis import costs,statevector,optimize
from verify import verify_solution

class Tests(unittest.TestCase):
 def test_penalty(self):
  a=np.array([[0,1],[1,0]],dtype=np.uint8); c=costs(a); self.assertEqual(c[3],0); self.assertEqual(c[1],1)
 def test_norm(self):
  a=np.array([[0,1],[1,0]],dtype=np.uint8); s,_=statevector(a,.31,.72); self.assertAlmostEqual(float(np.vdot(s,s).real),1,places=12)
 def test_simulator_identity_and_feasible(self):
  a=np.array([[0,1],[1,0]],dtype=np.uint8); r=optimize(a,20261227); self.assertEqual(r["execution_mode"],"simulation"); self.assertFalse(r["physical_qubits"]); self.assertTrue(verify_solution(a,r["vertices"])); self.assertEqual(r["validation_shots"],2048)
if __name__=="__main__": unittest.main()
