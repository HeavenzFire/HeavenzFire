import json
import os
import tempfile
import unittest
from unittest import mock
from pathlib import Path
from runner import PNG_MAGIC, comfy_dimensions, positive_env_int, run_pipeline, verify_run

VALID_PNG = PNG_MAGIC + b"\x00" * 12000

class RunnerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
    def tearDown(self):
        self.tmp.cleanup()
    def reason(self, request):
        return "adult character portrait, dark hair with violet highlights, violet eyes", "OLLAMA", "fake-ollama"
    def image(self, prompt):
        return VALID_PNG, "LOCAL_COMFYUI"

    def test_light_mode_defaults(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(comfy_dimensions(), (512, 768, 20))

    def test_light_mode_environment_overrides(self):
        with unittest.mock.patch.dict(os.environ, {
            "COMFY_WIDTH": "640", "COMFY_HEIGHT": "896", "COMFY_STEPS": "16"
        }, clear=True):
            self.assertEqual(comfy_dimensions(), (640, 896, 16))

    def test_light_mode_environment_rejects_invalid_values(self):
        with unittest.mock.patch.dict(os.environ, {"COMFY_STEPS": "0"}, clear=True):
            with self.assertRaisesRegex(ValueError, "COMFY_STEPS"):
                comfy_dimensions()

    def test_full_pipeline_pass_with_fake_backends(self):
        result = run_pipeline(self.root,self.reason,self.image,"pass-case")
        self.assertEqual(result["status"],"PASS")
        self.assertTrue(result["forge_inbox_staged"])
        self.assertFalse(result["glb_produced"])
        self.assertTrue(verify_run(self.root,"pass-case")[0])
    def test_placeholder_image_fails(self):
        result = run_pipeline(self.root,self.reason,lambda p:(b"placeholder"*1500,"LOCAL_COMFYUI"),"placeholder-case")
        self.assertEqual(result["status"],"FAIL")
        self.assertFalse(result["forge_inbox_staged"])
    def test_reason_failure_abstains_without_image_fallback(self):
        calls = []
        def broken(request):
            raise RuntimeError("Ollama unavailable")
        def forbidden(prompt):
            calls.append(prompt)
            return VALID_PNG,"ONLINE"
        result = run_pipeline(self.root,broken,forbidden,"reason-fail-case")
        self.assertEqual(result["status"],"ABSTAIN")
        self.assertEqual(calls,[])
    def test_tampered_ledger_detected(self):
        result = run_pipeline(self.root,self.reason,self.image,"tamper-case")
        ledger = self.root/"runs"/result["run_id"]/"ledger.jsonl"
        ledger.write_text(ledger.read_text(encoding="utf-8").replace('"request"','"tampered"'),encoding="utf-8")
        ok, message = verify_run(self.root,result["run_id"])
        self.assertFalse(ok)
        self.assertIn("ledger",message)
    def test_online_fallback_is_labeled(self):
        result = run_pipeline(self.root,self.reason,lambda p:(VALID_PNG,"ONLINE"),"online-case")
        self.assertEqual(result["image_source"],"ONLINE")
        self.assertEqual(result["status"],"PASS")
        saved = json.loads((self.root/"runs"/"online-case"/"result.json").read_text(encoding="utf-8"))
        self.assertEqual(saved["image_source"],"ONLINE")

if __name__ == "__main__":
    unittest.main(verbosity=2)
