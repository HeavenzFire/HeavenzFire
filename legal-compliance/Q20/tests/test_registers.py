"""Offline structural tests for the Q20 research registers.

Run: python -m unittest discover -s legal-compliance/Q20/tests -v
These checks validate structure only; they do not validate legal applicability.
"""
import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
REGISTERS = ROOT / "registers"


class Q20RegisterTests(unittest.TestCase):
    def load(self, name):
        with (REGISTERS / name).open(encoding="utf-8") as handle:
            return json.load(handle)

    def test_requirements_have_unique_ids_and_required_fields(self):
        data = self.load("requirements.json")
        self.assertEqual(data["schema_version"], "1.0.0")
        items = data["requirements"]
        ids = [item["id"] for item in items]
        self.assertEqual(len(ids), len(set(ids)))
        for item in items:
            for field in ("id", "area", "requirement", "trigger", "authority",
                          "status", "owner", "evidence", "review_cycle"):
                self.assertIn(field, item)
                self.assertIsNotNone(item[field])
            self.assertIn(item["status"], data["statuses"])

    def test_license_items_have_trigger_and_verification(self):
        data = self.load("licenses.json")
        ids = [item["id"] for item in data["items"]]
        self.assertEqual(len(ids), len(set(ids)))
        for item in data["items"]:
            for field in ("id", "jurisdiction", "activity", "possible_authority",
                          "trigger", "status", "verification"):
                self.assertTrue(item.get(field), f"{item.get('id')} missing {field}")

    def test_privacy_controls_have_evidence_and_status(self):
        data = self.load("privacy-controls.json")
        ids = [item["id"] for item in data["controls"]]
        self.assertEqual(len(ids), len(set(ids)))
        for item in data["controls"]:
            for field in ("id", "control", "baseline", "evidence", "status"):
                self.assertTrue(item.get(field), f"{item.get('id')} missing {field}")

    def test_research_docs_and_evidence_policy_exist(self):
        for relative in (
            "README.md",
            "research/organizational-options.md",
            "research/source-register.md",
            "evidence/README.md",
        ):
            self.assertTrue((ROOT / relative).is_file(), relative)

    def test_no_status_claims_as_legal_certification(self):
        readme = (ROOT / "README.md").read_text(encoding="utf-8").lower()
        self.assertIn("not a legal opinion", readme)
        self.assertIn("no legal determination", readme)
        self.assertIn("never mark a requirement verified", readme)


if __name__ == "__main__":
    unittest.main()
