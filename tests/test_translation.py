import json, tempfile, unittest
from pathlib import Path
from translation.engine import TranslationEngine
from translation.glossary import Glossary
from translation.documents import read_document, write_document

class FakeBackend:
    name = "fixture"
    def translate(self, text, source, target): return text.replace("hello", "hola")

class Tests(unittest.TestCase):
    def test_engine_metadata(self):
        r = TranslationEngine(FakeBackend()).translate("hello world", "en", "es")
        self.assertEqual((r.text, r.backend, r.source, r.target), ("hola world", "fixture", "en", "es"))
    def test_empty_rejected(self):
        with self.assertRaises(ValueError): TranslationEngine(FakeBackend()).translate(" ", "en", "es")
    def test_same_language_rejected(self):
        with self.assertRaises(ValueError): TranslationEngine(FakeBackend()).translate("hello", "en", "en")
    def test_glossary_longest_first(self):
        g = Glossary([{"source":"network","target":"red","from":"en","to":"es"},{"source":"network access","target":"acceso a red","from":"en","to":"es"}])
        self.assertEqual(g.apply("network access; network", "en", "es"), ("acceso a red; red", 2))
    def test_invalid_glossary(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"bad.json"; p.write_text(json.dumps({"bad":True}), encoding="utf-8")
            with self.assertRaises(ValueError): Glossary.load(p)
    def test_document_roundtrip(self):
        with tempfile.TemporaryDirectory() as d:
            a,b=Path(d)/"a.md",Path(d)/"b.md"; a.write_text("# hello\nworld",encoding="utf-8")
            write_document(b,read_document(a)); self.assertEqual(b.read_text(encoding="utf-8"),"# hello\nworld")
    def test_unsupported_document(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"x.odt"; p.write_text("x",encoding="utf-8")
            with self.assertRaises(ValueError): read_document(p)

if __name__ == "__main__": unittest.main()
