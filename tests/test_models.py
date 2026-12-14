import unittest
import numpy as np
from pbpk.models import (PBPKParameters, solve_pk, pk_mass_balance, solve_tumor,
                         solve_hcv, HCVParameters, solve_telomere, TelomereParameters, solve_hybrid)

class TestPBPK(unittest.TestCase):
    def test_zero_state_zero_input(self):
        s=solve_pk(np.zeros(7),t_span=(0,2),t_eval=np.linspace(0,2,101))
        self.assertTrue(np.allclose(s.y,0))
    def test_mass_balance(self):
        y0=np.array([10.,0,0,0,0,0,0]); t=np.linspace(0,5,5001)
        s=solve_pk(y0,t_span=(0,5),input_rate=.4,t_eval=t,rtol=1e-10,atol=1e-12)
        mb=pk_mass_balance(s,input_rate=.4)
        self.assertLess(mb["normalized_residual"],2e-5,mb)
    def test_no_clearance_conserves_mass(self):
        from dataclasses import replace
        p=PBPKParameters(renal_clearance=0.0)
        p=replace(p,liver=replace(p.liver,metabolism=0),tumor=replace(p.tumor,metabolism=0))
        s=solve_pk([10,0,0,0,0,0,0],t_span=(0,2),params=p,t_eval=np.linspace(0,2,301))
        self.assertLess(abs(np.sum(s.y[:,-1])-10),1e-7)
    def test_pk_solver_crosscheck(self):
        y0=[10,0,0,0,0,0,0]; t=np.linspace(0,3,301)
        a=solve_pk(y0,(0,3),method="BDF",t_eval=t)
        b=solve_pk(y0,(0,3),method="Radau",t_eval=t)
        self.assertLess(np.max(np.abs(a.y-b.y)),2e-5)

class TestTumor(unittest.TestCase):
    def test_no_drug_growth(self):
        s=solve_tumor((1,0,.05),(0,20),exposure=lambda t:0,t_eval=np.linspace(0,20,201))
        self.assertGreater(s.y[0,-1],s.y[0,0])
        self.assertTrue(np.all(s.y[0]>=0))
        self.assertTrue(np.all((s.y[2]>=0)&(s.y[2]<=1)))
    def test_exposure_reduces_growth(self):
        t=np.linspace(0,30,301)
        untreated=solve_tumor((1,0,.05),(0,30),exposure=lambda t:0,t_eval=t)
        exposed=solve_tumor((1,0,.05),(0,30),exposure=lambda t:5,t_eval=t)
        self.assertLess(exposed.y[0,-1],untreated.y[0,-1])

class TestHCV(unittest.TestCase):
    def test_zero_efficacy_equivalence(self):
        p=HCVParameters(max_efficacy_production=0,max_efficacy_infection=0)
        t=np.linspace(0,4,101)
        a=solve_hcv([1e8,1e5,1e4],(0,4),p=p,exposure=lambda t:0,t_eval=t)
        b=solve_hcv([1e8,1e5,1e4],(0,4),p=p,exposure=lambda t:3,t_eval=t)
        self.assertLess(np.max(np.abs(a.y-b.y)),1e-5)
    def test_full_production_block_clearance(self):
        p=HCVParameters(max_efficacy_production=1,max_efficacy_infection=0)
        t=np.linspace(0,2,101)
        s=solve_hcv([1e8,0,1e5],(0,2),p=p,exposure=lambda t:1e12,t_eval=t)
        self.assertLess(s.y[2,-1],s.y[2,0])
        self.assertTrue(np.all(s.y>=0))

class TestTelomere(unittest.TestCase):
    def test_linear_shortening_analytic(self):
        p=TelomereParameters(telomerase_extension=0,oxidative_shortening=0,
                             division_rate=.02,shortening_per_division=.05)
        s=solve_telomere((8,0,0,1e6,0),(0,100),p=p,t_eval=np.linspace(0,100,101))
        self.assertAlmostEqual(s.y[0,-1],8-.05*.02*100,places=7)
    def test_no_division_no_telomerase_no_stress_constant(self):
        p=TelomereParameters(division_rate=0,telomerase_extension=0,oxidative_shortening=0)
        s=solve_telomere((8,0,0,1e6,0),(0,10),p=p,t_eval=np.linspace(0,10,11))
        self.assertAlmostEqual(s.y[0,-1],8,places=8)

class TestHybrid(unittest.TestCase):
    def test_integrated_18_state_solver(self):
        t=np.linspace(0,2,101)
        s=solve_hybrid([1.0,0,0,0,0,0,0],t_span=(0,2),t_eval=t)
        self.assertTrue(s.success,s.message)
        self.assertEqual(s.y.shape,(18,len(t)))
        self.assertTrue(np.all(np.isfinite(s.y)))
        self.assertTrue(np.all(s.y>=-1e-7))

class TestDynamicPerfusion(unittest.TestCase):
    def test_hypoxia_reduces_perfused_fraction_and_couples_pbpk(self):
        from pbpk.perfusion import PerfusionParameters, solve_hybrid_perfusion
        t=np.linspace(0,5,101)
        s=solve_hybrid_perfusion([1.0,0,0,0,0,0,0],t_span=(0,5),
            perfusion=PerfusionParameters(baseline_fraction=.5,recovery_rate=.01,
                                          loss_rate=.2,hypoxic_fraction=1.0),
            input_rate=.1,t_eval=t)
        self.assertTrue(s.success,s.message)
        self.assertEqual(s.y.shape,(19,len(t)))
        self.assertLess(s.y[10,-1],s.y[10,0])
        self.assertTrue(np.all((s.y[10]>0)&(s.y[10]<=1)))
        self.assertTrue(np.all(np.isfinite(s.y)))

if __name__=="__main__": unittest.main()
