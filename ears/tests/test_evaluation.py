import json
import hashlib
from pathlib import Path
import tempfile
import unittest
import wave

from ears.evaluation import (
    Clip, StreamingPCMBuffer, evaluate_manifest, inspect_wav, load_manifest, resolve_clip, validate_real_clip_manifest,
)


def make_wav(path: Path, seconds=0.25, rate=8000, channels=1, width=2):
    frames = int(seconds * rate)
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(channels)
        wav.setsampwidth(width)
        wav.setframerate(rate)
        wav.writeframes(b"\x00" * frames * channels * width)


class EvaluationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        make_wav(self.root / "speech.wav", seconds=0.5)
        make_wav(self.root / "music.wav", seconds=1.0)

    def tearDown(self):
        self.temp.cleanup()

    def test_inspects_pcm_metadata(self):
        info = inspect_wav(self.root / "speech.wav")
        self.assertEqual((info.sample_rate, info.channels, info.sample_width), (8000, 1, 2))
        self.assertAlmostEqual(info.duration_seconds, 0.5)

    def test_evaluates_predictions_and_confusion(self):
        clips = [Clip("s1", "speech.wav", "speech"), Clip("m1", "music.wav", "music")]
        result = evaluate_manifest(clips, self.root, lambda _data, info: "speech" if info.duration_seconds < 1 else "music")
        self.assertEqual((result.clip_count, result.correct_count), (2, 2))
        self.assertEqual(result.accuracy, 1.0)
        self.assertEqual(result.confusion["speech"]["speech"], 1)
        self.assertEqual(result.confusion["music"]["music"], 1)
        self.assertGreaterEqual(result.p95_latency_ms, 0.0)

    def test_wrong_prediction_is_counted(self):
        result = evaluate_manifest([Clip("s1", "speech.wav", "speech")], self.root, lambda *_: "noise")
        self.assertEqual(result.correct_count, 0)
        self.assertEqual(result.per_class_recall["speech"], 0.0)

    def test_rejects_path_escape(self):
        with self.assertRaises(ValueError):
            resolve_clip(self.root, "../outside.wav")

    def test_rejects_unknown_prediction(self):
        with self.assertRaises(ValueError):
            evaluate_manifest([Clip("s1", "speech.wav", "speech")], self.root, lambda *_: "unknown")

    def test_loads_manifest_and_prioritizes_beethoven(self):
        manifest = self.root / "clips.jsonl"
        manifest.write_text(
            json.dumps({"id":"z", "path":"music.wav", "label":"music"}) + "\n" +
            json.dumps({"id":"b", "path":"music.wav", "label":"music", "tags":["beethoven_classical"]}) + "\n",
            encoding="utf-8",
        )
        clips = load_manifest(manifest)
        self.assertEqual([clip.clip_id for clip in clips], ["b", "z"])

    def test_empty_manifest_is_zero_not_nan(self):
        result = evaluate_manifest([], self.root, lambda *_: "silence")
        self.assertEqual(result.clip_count, 0)
        self.assertEqual(result.accuracy, 0.0)

    def test_beethoven_classical_template_is_prioritized_and_unmaterialized(self):
        template = Path(__file__).parent.parent / "datasets" / "beethoven_classical" / "manifest.template.jsonl"
        clips = load_manifest(template)
        self.assertEqual(len(clips), 100)
        self.assertTrue(all("beethoven_classical" in clip.tags for clip in clips[:10]))
        self.assertTrue(all("classical" in clip.tags and "beethoven_classical" not in clip.tags for clip in clips[10:20]))
        counts = {label: sum(clip.label == label for clip in clips) for label in ("music", "speech", "laughter", "silence", "noise")}
        self.assertEqual(counts, {"music": 20, "speech": 20, "laughter": 20, "silence": 20, "noise": 20})
        rows = [json.loads(line) for line in template.read_text(encoding="utf-8").splitlines() if line.strip()]
        self.assertTrue(all(row["path"].startswith("PENDING_LOCAL_ASSET/") for row in rows))
        self.assertTrue(all(row["recording_rights_status"] == "pending_review" for row in rows))
        self.assertTrue(all(row["sha256"] is None for row in rows))


    def test_real_clip_preflight_requires_cleared_rights_consent_hash_and_duration(self):
        path = self.root / "beethoven.wav"
        make_wav(path, seconds=8.0)
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        row = {"id":"beethoven-clip-01","path":"beethoven.wav","label":"music",
               "tags":["beethoven_classical","classical"],"split":"evaluation",
               "target_duration_seconds":8,"source_id":"recording-source-01",
               "recording_rights_status":"cleared","recording_license":"documented public-domain recording",
               "source_attribution":"owner-supplied source record","sha256":digest,
               "consent_status":"not_applicable"}
        manifest = self.root / "real.jsonl"
        manifest.write_text(json.dumps(row) + "\\n", encoding="utf-8")
        clips = validate_real_clip_manifest(manifest, self.root)
        self.assertEqual([clip.clip_id for clip in clips], ["beethoven-clip-01"])

        pending = dict(row, recording_rights_status="pending_review")
        manifest.write_text(json.dumps(pending) + "\\n", encoding="utf-8")
        with self.assertRaises(ValueError):
            validate_real_clip_manifest(manifest, self.root)

        wrong_hash = dict(row, sha256="0" * 64)
        manifest.write_text(json.dumps(wrong_hash) + "\\n", encoding="utf-8")
        with self.assertRaises(ValueError):
            validate_real_clip_manifest(manifest, self.root)

        wrong_duration = dict(row, target_duration_seconds=7)
        manifest.write_text(json.dumps(wrong_duration) + "\\n", encoding="utf-8")
        with self.assertRaises(ValueError):
            validate_real_clip_manifest(manifest, self.root)


class StreamingBufferTests(unittest.TestCase):
    def test_keeps_last_two_point_five_seconds(self):
        buffer = StreamingPCMBuffer( sample_rate=10, channels=1, sample_width=2, window_seconds=2.5)
        buffer.append(b"\x01\x00" * 20)
        self.assertAlmostEqual(buffer.buffered_seconds, 2.0)
        snapshot = buffer.append(b"\x02\x00" * 10)
        self.assertAlmostEqual(buffer.buffered_seconds, 2.5)
        self.assertEqual(len(snapshot), 50)
        self.assertEqual(snapshot[-2:], b"\x02\x00")

    def test_rejects_partial_frame(self):
        buffer = StreamingPCMBuffer(16000, 2, 2)
        with self.assertRaises(ValueError):
            buffer.append(b"\x00\x00\x00")

    def test_window_must_be_two_to_three_seconds(self):
        with self.assertRaises(ValueError):
            StreamingPCMBuffer(16000, 1, 2, window_seconds=1.5)


if __name__ == "__main__":
    unittest.main()
