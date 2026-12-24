import os,sys,time,unittest
ROOT=os.path.abspath(os.path.join(os.path.dirname(__file__),".."))
if ROOT not in sys.path:sys.path.insert(0,ROOT)
class TimedResult(unittest.TextTestResult):
 def startTest(self,t):self.t0=time.perf_counter();super().startTest(t)
 def stopTest(self,t):self.test_timings.append((t.id(),(time.perf_counter()-self.t0)*1000));super().stopTest(t)
class TimedRunner(unittest.TextTestRunner):
 resultclass=TimedResult
 def _makeResult(self):
  r=super()._makeResult();r.test_timings=[];return r
def discover(start,pattern):return unittest.defaultTestLoader.discover(start_dir=start,pattern=pattern)
def main():
 groups=[("PBPK engine",discover("tests","test_zachary_dakota_hulse_pbpk.py")),("Oncology",discover("tests","test_zachary_dakota_hulse_oncology_compound.py")),("Avatar",discover("tests","test_zachary_dakota_hulse_embodied_avatar.py")),("HTTP integration",discover("tests","test_pbpk_http_service.py")),("Evidence integrity",discover("benchmarks/evidence-packet-integrity-v1","test_*.py")),("Reproducibility",discover("benchmarks/pbpk-reproducibility-v1","test_*.py"))]
 suite=unittest.TestSuite();counts=[]
 for name,s in groups:counts.append((name,s.countTestCases()));suite.addTests(s)
 print("PBPK suite inventory",counts);r=TimedRunner(verbosity=2).run(suite)
 print("PER_TEST_LATENCY_MS")
 for name,ms in sorted(r.test_timings,key=lambda x:x[1],reverse=True):print(f"{ms:.3f} {name}")
 failed=len(r.failures)+len(r.errors);print(f"PBPK_CI_SUMMARY total={sum(n for _,n in counts)} passed={r.testsRun-failed} failed={failed} skipped={len(r.skipped)}")
 return 0 if r.wasSuccessful() else 1
if __name__=="__main__":raise SystemExit(main())
