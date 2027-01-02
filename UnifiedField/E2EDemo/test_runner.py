import json
import os
import tempfile
import unittest
from unittest import mock
from pathlib import Path
from runner import PNG_MAGIC, comfy_dimensions, comfy_workflow, positive_env_int, run_pipeline, verify_run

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
        with mock.patch.dict(os.environ, {
            "COMFY_WIDTH": "640", "COMFY_HEIGHT": "896", "COMFY_STEPS": "16"
        }, clear=True):
            self.assertEqual(comfy_dimensions(), (640, 896, 16))

    def test_light_mode_environment_rejects_invalid_values(self):
        with mock.patch.dict(os.environ, {"COMFY_STEPS": "0"}, clear=True):
            with self.assertRaisesRegex(ValueError, "COMFY_STEPS"):
                comfy_dimensions()

    def test_cfg_rejects_non_finite_values(self):
        for raw in ("nan", "inf", "-inf", "0"):
            with self.subTest(raw=raw), mock.patch.dict(os.environ, {"COMFY_CFG": raw}, clear=True):
                with self.assertRaisesRegex(ValueError, "COMFY_CFG"):
                    comfy_dimensions()

    def test_lcm_workflow_shape_with_fake_backend(self):
        with mock.patch.dict(os.environ, {
            "COMFY_CHECKPOINT":"v1-5-pruned-emaonly-fp16.safetensors",
            "COMFY_LCM":"1",
            "COMFY_LCM_LORA":"LCM-SD15.safetensors",
        }, clear=True):
            workflow = comfy_workflow("synthetic prompt")
        self.assertEqual(workflow["8"]["class_type"], "LoraLoader")
        self.assertEqual(workflow["8"]["inputs"]["lora_name"], "LCM-SD15.safetensors")
        self.assertEqual(workflow["5"]["inputs"]["steps"], 6)
        self.assertEqual(workflow["5"]["inputs"]["cfg"], 1.5)
        self.assertIsInstance(workflow["5"]["inputs"]["seed"], int)
        self.assertEqual(workflow["5"]["inputs"]["model"], ["8", 0])
        self.assertEqual(workflow["2"]["inputs"]["clip"], ["8", 1])

    def test_lcm_is_disabled_by_default(self):
        with mock.patch.dict(os.environ, {"COMFY_CHECKPOINT":"test.safetensors"}, clear=True):
            workflow = comfy_workflow("synthetic prompt")
        self.assertNotIn("8", workflow)
        self.assertEqual(workflow["5"]["inputs"]["steps"], 20)
        self.assertEqual(workflow["5"]["inputs"]["cfg"], 7.0)

    def test_full_pipeline_pass_with_fake_backends(self):
        result = run_pipeline(self.root,self.reason,self.image,"pass-case")
        self.assertEqual(result["status"],"PASS")
        self.assertTrue(result["forge_inbox_staged"])
        self.assertFalse(result["glb_produced"])
        self.assertTrue(verify_run(self.root,"pass-case")[0])
        saved = json.loads((self.root/"runs"/"pass-case"/"result.json").read_text(encoding="utf-8"))
        for field in ("reason_ms", "image_ms", "forge_ms", "total_ms"):
            self.assertIn(field, saved)
            self.assertIsInstance(saved[field], (int, float))
            self.assertGreaterEqual(saved[field], 0)
        self.assertGreaterEqual(saved["total_ms"], saved["reason_ms"])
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
