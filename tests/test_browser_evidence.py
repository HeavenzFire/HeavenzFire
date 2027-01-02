"""Strict privacy and provenance tests for schema-only browser evidence."""
from __future__ import annotations
import tempfile
import unittest
from pathlib import Path
from capability_independence.browser_evidence import validate_record, ingest_browser_evidence, ingest_browser_evidence_file
from capability_independence.knowledge import KnowledgeStore
def fixture():
    return {"schema": "heavenzfire.browser-evidence.v1", "observed_at": "2027-01-02T13:00:00.000Z",
        "target_id_sha256": "a" * 64, "origin": "https://example.test",
        "frame_origins": ["https://example.test", "https://cdn.example.test"], "storage_usage_bytes": 1024,
        "storage_quota_bytes": 4096, "indexeddb": [{"name": "app-db", "version": 2, "stores": [{
            "name": "records", "keyPath": {"type": "string", "value": "id"}, "autoIncrement": False,
            "indexes": [{"name": "by-date", "keyPath": {"type": "string", "value": "createdAt"}, "unique": False, "multiEntry": False}]}]}],
        "service_worker_origins": ["https://example.test"]}
class BrowserEvidenceTests(unittest.TestCase):
    def test_valid_record_is_normalized(self):
        clean = validate_record(fixture()); self.assertEqual(clean["origin"], "https://example.test")
        self.assertEqual(clean["indexeddb"][0]["stores"][0]["name"], "records")
    def test_unknown_fields_and_private_payloads_fail_closed(self):
        for field in ("cookies", "headers", "body", "messages", "storage_values", "token"):
            bad = fixture(); bad[field] = "private"
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, "unknown_fields"): validate_record(bad)
    def test_origin_must_be_origin_only(self):
        bad = fixture(); bad["origin"] = "https://example.test/path?token=secret"
        with self.assertRaisesRegex(ValueError, "origin_must_not_include"): validate_record(bad)
    def test_ingestion_persists_hash_receipts_and_retrievable_schema(self):
        with tempfile.TemporaryDirectory() as d:
            db, ledger = Path(d)/"knowledge.db", Path(d)/"ledger.jsonl"
            result = ingest_browser_evidence([fixture()], db, ledger)
            self.assertEqual(result["ingested_records"], 1); self.assertTrue(result["ledger_verified"])
            with KnowledgeStore(db) as store:
                hits = store.search("IndexedDB records by-date", 5)
                self.assertTrue(hits); self.assertIn("by-date", hits[0].text)
    def test_knowledge_service_ingests_browser_records_directly(self):
        from capability_independence.knowledge_service import KnowledgeService
        with tempfile.TemporaryDirectory() as d:
            service = KnowledgeService(Path(d)/"corpus", Path(d)/"knowledge.db", Path(d)/"ledger.jsonl")
            try:
                result = service.ingest_browser_evidence_records([fixture()])
                self.assertEqual(result["ingested_records"], 1)
                self.assertTrue(result["ledger_verified"])
            finally:
                service.close()
    def test_jsonl_import_rejects_malformed_records(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)/"evidence.jsonl"; p.write_text('{"schema":"wrong"}' + chr(10), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "schema_mismatch"):
                ingest_browser_evidence_file(p, Path(d)/"k.db", Path(d)/"l.jsonl")
if __name__ == "__main__": unittest.main()
