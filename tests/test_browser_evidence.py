"""Strict privacy and provenance tests for schema-only browser evidence."""
from __future__ import annotations
import json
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
    def test_gemini_cli_registers_all_first_party_servers_through_local_launchers(self):
        settings_path = Path(".gemini/settings.json")
        settings = json.loads(settings_path.read_text(encoding="utf-8"))
        servers = settings["mcpServers"]
        expected = {
            "heavenzfire-knowledge": ["tools/mcp-launcher.cjs", "knowledge"],
            "heavenzfire-browser": ["tools/mcp-launcher.cjs", "browser"],
            "heavenzfire-browser-platform": ["tools/mcp-launcher.cjs", "browser-platform"],
        }
        for name, args in expected.items():
            with self.subTest(server=name):
                self.assertEqual(servers[name]["command"], "node")
                self.assertEqual(servers[name]["args"], args)
                self.assertEqual(servers[name]["cwd"], ".")
                self.assertIn(name, settings["mcp"]["allowed"])
        browser = servers["heavenzfire-browser"]
        self.assertEqual(browser["env"]["HF_EXTENSION_ID"], "${HF_EXTENSION_ID}")
        self.assertEqual(browser["env"]["HF_BRIDGE_TOKEN"], "${HF_BRIDGE_TOKEN}")
        self.assertNotIn("GEMINI_API_KEY", servers["heavenzfire-knowledge"].get("env", {}))
        self.assertEqual(set(settings["mcp"]["allowed"]), set(expected))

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
    def test_nested_key_paths_reject_unbounded_or_non_schema_values(self):
        cases = [
            {"type": "string", "value": {"message": "private"}},
            {"type": "string", "value": "x" * 129},
            {"type": "array", "value": ["x"] * 33},
            {"type": "object", "value": "not an IndexedDB key path"},
            {"type": ["unhashable"], "value": "invalid"},
        ]
        for key_path in cases:
            bad = fixture()
            bad["indexeddb"][0]["stores"][0]["keyPath"] = key_path
            with self.subTest(key_path=key_path), self.assertRaisesRegex(ValueError, "store_key_path_invalid"):
                validate_record(bad)

    def test_bounded_oversize_error_code_is_accepted(self):
        record = {
            "schema": "heavenzfire.browser-evidence.v1",
            "observed_at": "2027-01-02T13:00:00.000Z",
            "target_id_sha256": "a" * 64,
            "origin": "https://example.test",
            "observation_error": "target_snapshot_too_large",
        }
        self.assertEqual(validate_record(record)["observation_error"], "target_snapshot_too_large")

    def test_error_metadata_is_a_fixed_code_not_free_text(self):
        bad = fixture()
        bad["observation_error"] = "private message text or token"
        with self.assertRaisesRegex(ValueError, "error_invalid"):
            validate_record(bad)

    def test_timestamp_must_be_timezone_aware_iso8601(self):
        for timestamp in ("yesterday", "2027-01-02T13:00:00", "2027-01-02T99:00:00Z"):
            bad = fixture()
            bad["observed_at"] = timestamp
            with self.subTest(timestamp=timestamp), self.assertRaisesRegex(ValueError, "timestamp"):
                validate_record(bad)

    def test_origin_arrays_and_nested_schema_types_are_bounded(self):
        bad = fixture()
        bad["frame_origins"] = "https://example.test"
        with self.assertRaisesRegex(ValueError, "frame_origins_invalid"):
            validate_record(bad)
        bad = fixture()
        bad["indexeddb"][0]["stores"][0]["indexes"][0]["name"] = "x" * 129
        with self.assertRaisesRegex(ValueError, "index_name_invalid"):
            validate_record(bad)

    def test_invalid_later_record_is_rejected_before_any_ingestion(self):
        with tempfile.TemporaryDirectory() as d:
            db, ledger = Path(d)/"knowledge.db", Path(d)/"ledger.jsonl"
            bad = fixture()
            bad["observation_error"] = "untrusted free text"
            with self.assertRaisesRegex(ValueError, "error_invalid"):
                ingest_browser_evidence([fixture(), bad], db, ledger)
            self.assertFalse(db.exists())
            self.assertFalse(ledger.exists())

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
