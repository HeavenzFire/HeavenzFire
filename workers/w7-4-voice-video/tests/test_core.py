import ast
import pathlib
import unittest

import numpy as np

from heavenzfire_voice.avatar import rms_visemes
from heavenzfire_voice.speech import PiperTTS, WhisperCppSTT

ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC = ROOT / "src" / "heavenzfire_voice"


class AvatarTests(unittest.TestCase):
    def test_silence_stays_closed_and_loud_audio_opens_jaw(self):
        audio = np.concatenate([np.zeros(640), np.full(640, 0.5, dtype=np.float32)])
        frames = rms_visemes(audio, sample_rate=16000, frame_ms=40)
        self.assertEqual(frames[0]["jaw_open"], 0.0)
        self.assertGreater(frames[-1]["jaw_open"], 0.9)

    def test_rejects_stereo_and_invalid_audio(self):
        with self.assertRaises(ValueError):
            rms_visemes(np.zeros((20, 2)))
        with self.assertRaises(ValueError):
            rms_visemes(np.array([np.nan], dtype=np.float32))

    def test_empty_audio_returns_empty_envelope(self):
        self.assertEqual(rms_visemes(np.array([], dtype=np.float32)), [])


class SpeechAdapterTests(unittest.TestCase):
    def test_missing_local_assets_fail_closed(self):
        with self.assertRaises(FileNotFoundError):
            WhisperCppSTT(ROOT / "missing-whisper", ROOT / "missing-model.bin")
        with self.assertRaises(FileNotFoundError):
            PiperTTS(ROOT / "missing-piper", ROOT / "missing-voice.onnx")


class PrivacyPolicyTests(unittest.TestCase):
    def test_source_has_no_known_telemetry_or_remote_model_endpoints(self):
        forbidden = ("telemetry", "analytics", "sentry.io", "posthog", "segment.com",
                     "huggingface.co", "api.openai.com", "requests.post", "httpx.post")
        for path in SRC.glob("*.py"):
            source = path.read_text(encoding="utf-8").lower()
            for token in forbidden:
                self.assertNotIn(token, source, f"{token} found in {path.name}")

    def test_subprocess_calls_never_use_shell(self):
        for path in SRC.glob("*.py"):
            tree = ast.parse(path.read_text(encoding="utf-8"))
            for node in ast.walk(tree):
                if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
                    if node.func.attr == "run":
                        shell_keywords = [kw for kw in node.keywords if kw.arg == "shell"]
                        self.assertTrue(shell_keywords, f"missing shell=False in {path.name}")
                        self.assertIsInstance(shell_keywords[0].value, ast.Constant)
                        self.assertIs(shell_keywords[0].value.value, False)


if __name__ == "__main__":
    unittest.main()
