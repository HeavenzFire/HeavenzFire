import json
import tempfile
import unittest
from pathlib import Path
from urllib.parse import urlparse
from tools.evidence_reconcile import reconcile

class FakeGetter:
    def __call__(self,url,token=None):
        path=urlparse(url).path
        if path.endswith("/branches"):
            return ([{"name":"worker/demo","protected":False,"commit":{"sha":"b"*40,"url":"commit-url"}}],"")
        if path.endswith("/pulls"):
            return ([{"number":7,"title":"demo","state":"open","draft":False,"merged_at":None,"base":{"ref":"main"},"head":{"ref":"worker/demo","sha":"b"*40},"html_url":"https://github.test/pr/7","updated_at":"2026-01-01"}],"")
        if path.endswith("/pulls/7/files"):
            return ([{"filename":"src/a.py","status":"added","additions":5,"deletions":0,"changes":5,"sha":"c"*40}],"")
        if path.endswith("/pulls/7/commits"):
            return ([{"sha":"b"*40,"commit":{"message":"test commit"},"author":{"login":"worker"},"html_url":"commit"}],"")
        if path.endswith("/check-runs"):
            conclusion="failure" if "fail" in url else "success"
            return ({"check_runs":[{"name":"unit","status":"completed","conclusion":conclusion,"id":9}]},"")
        if path.endswith("/status"):
            return ({"state":"success"},"")
        raise AssertionError("Unexpected API path: "+path)

class FailedGetter(FakeGetter):
    def __call__(self,url,token=None):
        if url.endswith("/check-runs?per_page=100"):
            return ({"check_runs":[{"name":"unit","status":"completed","conclusion":"failure","id":10}]},"")
        return super().__call__(url,token)

class ReconcileTests(unittest.TestCase):
    def test_collects_branch_pr_files_commits_and_ci(self):
        with tempfile.TemporaryDirectory() as tmp:
            result=reconcile("owner/repo",tmp,getter=FakeGetter())
            self.assertEqual(result["branch_count"],1)
            self.assertEqual(result["pull_request_count"],1)
            pr=result["pull_requests"][0]
            self.assertEqual(pr["files"][0]["path"],"src/a.py")
            self.assertEqual(pr["commits"],["b"*40])
            self.assertEqual(pr["check_summary"]["failed"],0)
            self.assertEqual(pr["acceptance"]["merge_gate"],"HOLD")
            self.assertFalse(result["policy"]["main_mutated"])
            saved=json.loads((Path(tmp)/"reconciliation.json").read_text())
            self.assertEqual(saved["schema"],"heavenzfire.evidence-reconciliation.v1")
            self.assertTrue((Path(tmp)/"AUDIT-INDEX.md").exists())
    def test_failed_ci_stays_failed_and_hold(self):
        with tempfile.TemporaryDirectory() as tmp:
            result=reconcile("owner/repo",tmp,getter=FailedGetter())
            self.assertEqual(result["pull_requests"][0]["check_summary"]["failed"],1)
            self.assertEqual(result["pull_requests"][0]["acceptance"]["merge_gate"],"HOLD")

if __name__=="__main__": unittest.main()
