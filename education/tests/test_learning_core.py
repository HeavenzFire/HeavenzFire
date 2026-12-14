import json
import tempfile
import unittest
from pathlib import Path

from education.learning_core import CurriculumError, LearningSystem


ROOT = Path(__file__).resolve().parents[1]


class LearningSystemTests(unittest.TestCase):
    def setUp(self):
        self.system = LearningSystem(ROOT / "curricula")

    def test_catalog_loads_all_tracks(self):
        courses = self.system.list_courses()
        self.assertEqual(
            {c["course_id"] for c in courses},
            {"medical-foundations", "iot-systems", "quota-free-computing"},
        )

    def test_assessment_pass_and_fail(self):
        passed = self.system.assess("iot-systems", "iot-101",
                                    {"q1": "a", "q2": "b", "q3": "a"})
        failed = self.system.assess("iot-systems", "iot-101",
                                    {"q1": "a"})
        self.assertTrue(passed["passed"])
        self.assertFalse(failed["passed"])
        self.assertEqual(passed["score_percent"], 100)

    def test_medical_safety_gate_is_perfect_score(self):
        result = self.system.assess("medical-foundations", "med-102",
                                    {"q1": "a", "q2": "a"})
        self.assertFalse(result["passed"])

    def test_unknown_course_and_module_rejected(self):
        with self.assertRaises(CurriculumError):
            self.system.get_lesson("../secrets", "x")
        with self.assertRaises(CurriculumError):
            self.system.get_lesson("iot-systems", "missing")

    def test_progress_is_local_and_minimal(self):
        result = self.system.assess("quota-free-computing", "qfc-101",
                                    {"q1": "a", "q2": "a", "q3": "b"})
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "progress.json"
            self.system.record_result(path, "learner-local-1",
                                      "quota-free-computing", "qfc-101", result)
            records = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(len(records), 1)
            self.assertEqual(records[0]["learner_id"], "learner-local-1")
            self.assertNotIn("patient", path.read_text(encoding="utf-8").lower())

    def test_result_course_mismatch_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError):
                self.system.record_result(Path(tmp) / "p.json", "learner",
                                          "iot-systems", "iot-101",
                                          {"course_id": "medical-foundations",
                                           "module_id": "iot-101"})

    def test_invalid_curriculum_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "broken.json"
            path.write_text(json.dumps({"course_id": "broken", "title": "x",
                                        "modules": []}), encoding="utf-8")
            with self.assertRaises(CurriculumError):
                LearningSystem(Path(tmp)).list_courses()


if __name__ == "__main__":
    unittest.main()
