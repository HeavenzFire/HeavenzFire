import tempfile
import unittest
from pathlib import Path
from scripts.validate_runbooks import heading_slug, validate, validate_links, validate_python_commands

class RunbookValidatorTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "docs/runbooks").mkdir(parents=True)
        (self.root / "tests").mkdir()
        (self.root / "tools").mkdir()
        (self.root / "tests/__init__.py").write_text("", encoding="utf-8")
        (self.root / "tests/test_ok.py").write_text("", encoding="utf-8")
        (self.root / "tools/check.py").write_text("pass\n", encoding="utf-8")
    def tearDown(self):
        self.tmp.cleanup()
    def write_doc(self, content):
        path = self.root / "docs/runbooks/README.md"
        path.write_text(content, encoding="utf-8")
        return path
    def test_heading_slug(self):
        self.assertEqual(heading_slug("A **Useful** Heading!"), "a-useful-heading")
    def test_valid_relative_link_and_anchor(self):
        (self.root / "docs/runbooks/guide.md").write_text("# Start Here\n", encoding="utf-8")
        self.write_doc("[Guide](guide.md#start-here)\n")
        self.assertEqual(validate(self.root, self.root / "docs/runbooks"), [])
    def test_missing_link_target_is_reported(self):
        self.write_doc("[Missing](not-here.md)\n")
        errors = validate_links(self.root, [self.root / "docs/runbooks/README.md"])
        self.assertTrue(any("missing link target" in error for error in errors))
    def test_missing_anchor_is_reported(self):
        (self.root / "docs/runbooks/guide.md").write_text("# Present\n", encoding="utf-8")
        self.write_doc("[Guide](guide.md#absent)\n")
        errors = validate_links(self.root, [self.root / "docs/runbooks/README.md"])
        self.assertTrue(any("missing anchor" in error for error in errors))
    def test_python_script_and_unittest_module_exist(self):
        self.write_doc("~~~powershell\npython -m unittest tests.test_ok -v\npython tools/check.py\n~~~\n")
        self.assertEqual(validate_python_commands(self.root, [self.root / "docs/runbooks/README.md"]), [])
    def test_missing_python_target_is_reported(self):
        self.write_doc("~~~powershell\npython tools/missing.py\npython -m unittest tests.test_missing\n~~~\n")
        errors = validate_python_commands(self.root, [self.root / "docs/runbooks/README.md"])
        self.assertEqual(len(errors), 2)
        self.assertTrue(any("missing Python script" in error for error in errors))
        self.assertTrue(any("missing unittest module" in error for error in errors))
    def test_external_links_are_ignored(self):
        self.write_doc("[External](https://example.invalid/path)\n")
        self.assertEqual(validate_links(self.root, [self.root / "docs/runbooks/README.md"]), [])

if __name__ == "__main__":
    unittest.main()
