"""Tests for the remaining Knowledge Fabric math, capacity and receipt integrations."""
from __future__ import annotations

import json
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from capability_independence.knowledge_capacity import capacity_snapshot
from capability_independence.knowledge_evaluation import duckdb_ledger_summary, evaluate_retrieval
from capability_independence.knowledge_receipts import build_evidence_receipt, verify_brain_receipts
from capability_independence.ledger import EvidenceLedger
from capability_independence.knowledge import KnowledgeStore


class EvaluationTests(unittest.TestCase):
    def test_recall_mrr_ndcg_and_deterministic_receipt(self):
        rankings = {"q1": ["a", "b", "c"], "q2": ["x"]}
        relevant = {"q1": ["b", "c"], "q2": ["z"]}
        first = evaluate_retrieval(rankings, relevant, k=2)
        second = evaluate_retrieval(rankings, relevant, k=2)
        self.assertEqual(first, second)
        self.assertEqual(first["query_count"], 2)
        self.assertEqual(first["recall_at_k"], 0.25)
        self.assertEqual(first["mrr_at_k"], 0.25)
        self.assertEqual(first["hit_rate_at_k"], 0.5)
        self.assertEqual(len(first["receipt_sha256"]), 64)

    def test_invalid_evaluation_inputs_fail_closed(self):
        with self.assertRaisesRegex(ValueError, "query_ids"):
            evaluate_retrieval({"q1": ["a"]}, {"q2": ["a"]})
        with self.assertRaisesRegex(ValueError, "duplicate"):
            evaluate_retrieval({"q1": ["a", "a"]}, {"q1": ["a"]})
        with self.assertRaisesRegex(ValueError, "evaluation_k"):
            evaluate_retrieval({"q1": ["a"]}, {"q1": ["a"]}, 0)

    def test_duckdb_summary_requires_valid_ledger(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "ledger.jsonl"
            ledger = EvidenceLedger(path)
            ledger.append({"kind": "brain_answer_verified", "lane": "local_llama_cpp", "provider": "fixture"})
            try:
                result = duckdb_ledger_summary(path)
            except RuntimeError as exc:
                if "install requirements-knowledge-analytics" in str(exc):
                    self.skipTest("optional DuckDB dependency is not installed")
                raise
            self.assertEqual(result["engine"], "duckdb")
            self.assertTrue(result["ledger_verified"])
            self.assertEqual(result["event_counts"], [{"kind": "brain_answer_verified", "records": 1}])


class _CapacityHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/readyz":
            body, status = {"ready": True}, 200
        elif self.path == "/health":
            body, status = {"status": "ok"}, 200
        elif self.path == "/v1/models":
            body, status = {"data": [{"id": "hf-test-model"}]}, 200
        elif self.path == "/api/tags":
            body, status = {"models": [{"name": "tiny-local:latest"}]}, 200
        else:
            body, status = {"error": "not found"}, 404
        raw = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def log_message(self, *_):
        pass


class CapacityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), _CapacityHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def test_capacity_is_measured_from_live_loopback_services(self):
        with tempfile.TemporaryDirectory() as folder:
            receipt = capacity_snapshot(
                Path(folder) / "knowledge.sqlite3",
                qdrant_url=self.base,
                llama_url=self.base,
                ollama_url=self.base,
            )
        self.assertEqual(receipt["egress_policy"], "loopback_only")
        self.assertEqual(receipt["services"]["healthy_count"], 3)
        self.assertEqual(receipt["model_inventory"]["status"], "measured")
        self.assertEqual(receipt["model_inventory"]["model_ids"], [
            "llama_cpp/hf-test-model", "ollama/tiny-local:latest"
        ])
        self.assertEqual(len(receipt["receipt_sha256"]), 64)

    def test_capacity_rejects_non_loopback_service_urls(self):
        with self.assertRaisesRegex(ValueError, "loopback"):
            capacity_snapshot(qdrant_url="http://example.com:6333")


class ReceiptTests(unittest.TestCase):
    def _ledger_with_verified_answer(self, path):
        ledger = EvidenceLedger(path)
        run_id, attempt_id = "run-fixture", "attempt-fixture"
        chunk_id, source_digest = "a" * 64, "b" * 64
        output_digest, answer_digest = "c" * 64, "d" * 64
        start = ledger.append({
            "kind": "brain_inference_started", "run_id": run_id, "attempt_id": attempt_id,
            "model_id": "fixture-model", "lane": "local_llama_cpp",
        })
        response = ledger.append({
            "kind": "brain_inference_response", "run_id": run_id, "attempt_id": attempt_id,
            "model_id": "fixture-model", "lane": "local_llama_cpp", "output_sha256": output_digest,
        })
        ledger.append({
            "kind": "brain_answer_verified", "run_id": run_id, "attempt_id": attempt_id,
            "model_id": "fixture-model", "lane": "local_llama_cpp", "output_sha256": output_digest,
            "answer_sha256": answer_digest, "citations": [chunk_id], "chunk_ids": [chunk_id],
            "source_sha256s": [source_digest], "inference_start_receipt_hash": start["record_hash"],
            "inference_response_receipt_hash": response["record_hash"],
        })
        return ledger

    def test_inference_and_citation_receipt_links_are_independently_verified(self):
        with tempfile.TemporaryDirectory() as folder:
            ledger = self._ledger_with_verified_answer(Path(folder) / "ledger.jsonl")
            result = verify_brain_receipts(ledger.records())
            self.assertTrue(result["all_verified"])
            self.assertEqual(result["verified_answer_count"], 1)
            self.assertEqual(result["invalid_answer_count"], 0)

    def test_unlinked_or_non_retrieved_citation_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            ledger = self._ledger_with_verified_answer(Path(folder) / "ledger.jsonl")
            records = ledger.records()
            records[-1]["event"]["citations"] = ["e" * 64]
            result = verify_brain_receipts(records)
            self.assertFalse(result["all_verified"])
            self.assertEqual(result["invalid_answer_count"], 1)

    def test_composite_receipt_reads_sqlite_read_only_and_verifies_ledger(self):
        with tempfile.TemporaryDirectory() as folder:
            database, ledger_path = Path(folder) / "knowledge.db", Path(folder) / "ledger.jsonl"
            with KnowledgeStore(database) as store:
                from capability_independence.ingest import ingest_text
                store.ingest(ingest_text("fixture.md", "receipt source text"))
            self._ledger_with_verified_answer(ledger_path)
            receipt = build_evidence_receipt(ledger_path, database)
            self.assertTrue(receipt["ledger"]["verified"])
            self.assertEqual(receipt["corpus"], {"status": "measured", "documents": 1, "chunks": 1})
            self.assertEqual(receipt["grounded_brain"]["verified_answer_count"], 1)
            self.assertIn("not instrumented", receipt["egress"]["observed_egress"])


if __name__ == "__main__":
    unittest.main()
