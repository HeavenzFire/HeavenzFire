import importlib.util, json, tempfile, unittest
from pathlib import Path

MODULE = Path(__file__).resolve().parents[2] / "tools/w2_7/verify.py"
spec = importlib.util.spec_from_file_location("w2_verify", MODULE)
verify = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)

class HarnessTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name)
        (self.root/"proof.txt").write_text("observable result",encoding="utf-8")
        self.record={"test_id":"T-001","draft_id":"D04","artifact":"tools/w2_7/verify.py",
          "artifact_revision":"deadbeef","environment":"Python 3.x","procedure":"run assertion",
          "expected":"reject malformed record","observed":"rejected","status":"PASS",
          "executed_at":"2026-12-14T00:00:00Z","executor":"unit-test","evidence":["proof.txt"]}
    def tearDown(self): self.tmp.cleanup()
    def test_valid_pass_with_existing_evidence(self):
        self.assertEqual([],verify.validate_result(self.record,self.root))
    def test_pass_without_evidence_rejected(self):
        self.record["evidence"]=[]
        self.assertTrue(verify.validate_result(self.record,self.root))
    def test_path_traversal_rejected(self):
        self.record["evidence"]=["../../secret"]
        self.assertTrue(verify.validate_result(self.record,self.root))
    def test_missing_executor_rejected_for_pass(self):
        self.record["executor"]=""
        self.assertTrue(verify.validate_result(self.record,self.root))
    def test_unknown_status_rejected(self):
        self.record["status"]="SUCCESS"
        self.assertTrue(verify.validate_result(self.record,self.root))
    def test_missing_evidence_file_rejected(self):
        self.record["evidence"]=["does-not-exist.txt"]
        self.assertTrue(verify.validate_result(self.record,self.root))
    def test_manifest_has_unique_test_ids(self):
        manifest=json.loads(verify.MANIFEST.read_text(encoding="utf-8"))
        self.assertEqual([],verify.validate_manifest(manifest))
        manifest["drafts"][1]["tests"].append(manifest["drafts"][0]["tests"][0])
        self.assertTrue(verify.validate_manifest(manifest))
if __name__=="__main__": unittest.main()
