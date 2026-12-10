import json
import tempfile
import unittest
from pathlib import Path

from capability_independence import (
    Capability, DocumentRecord, EvidenceLedger, ModelBackend, ModelRouter,
    ToolRegistry, ToolSpec, ingest_text,
)


class RegistryTests(unittest.TestCase):
    def test_authorization_is_fail_closed(self):
        registry = ToolRegistry([ToolSpec("reader", frozenset({Capability.LOCAL_FILE_READ}),
                                          "Read explicitly selected local files")])
        self.assertTrue(registry.authorize("reader", frozenset({Capability.LOCAL_FILE_READ})))
        self.assertFalse(registry.authorize("reader", frozenset()))
        self.assertFalse(registry.authorize("missing", frozenset({Capability.LOCAL_FILE_READ})))

    def test_duplicate_tool_rejected(self):
        spec = ToolSpec("reader", frozenset(), "reader")
        registry = ToolRegistry([spec])
        with self.assertRaises(ValueError):
            registry.register(spec)


class RouterTests(unittest.TestCase):
    def test_selects_cheapest_available_local_backend(self):
        router = ModelRouter([
            ModelBackend("z", "http://127.0.0.1:11434", frozenset({"chat"}), 0, True, True),
            ModelBackend("a", "http://127.0.0.1:1234", frozenset({"chat"}), 0, True, True),
            ModelBackend("offline", "http://127.0.0.1:8000", frozenset({"chat"}), 0, False, True),
        ])
        self.assertEqual(router.route(frozenset({"chat"})).name, "a")

    def test_no_implicit_paid_fallback(self):
        router = ModelRouter([ModelBackend("cloud", "https://example.invalid", frozenset({"chat"}),
                                           1.0, True, False)])
        with self.assertRaises(LookupError):
            router.route(frozenset({"chat"}))


class IngestionTests(unittest.TestCase):
    def test_normalizes_and_hashes_text(self):
        doc = ingest_text("notes.md", "hello  \r\nworld  \r\n")
        self.assertEqual(doc.text, "hello\nworld")
        self.assertEqual(len(doc.content_sha256), 64)
        self.assertEqual(doc.media_type, "text/markdown")

    def test_size_limit(self):
        with self.assertRaises(ValueError):
            ingest_text("large.txt", "12345", max_bytes=4)


class LedgerTests(unittest.TestCase):
    def test_hash_chain_and_tamper_detection(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "evidence.jsonl"
            ledger = EvidenceLedger(path)
            ledger.append({"kind": "ingested", "digest": "abc"})
            ledger.append({"kind": "routed", "backend": "local"})
            self.assertTrue(ledger.verify())
            records = ledger.records()
            records[0]["event"]["digest"] = "tampered"
            path.write_text("\n".join(json.dumps(item) for item in records) + "\n")
            self.assertFalse(ledger.verify())


if __name__ == "__main__":
    unittest.main()
