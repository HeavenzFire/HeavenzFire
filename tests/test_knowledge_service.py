"""Security, citation, namespace and fallback tests; no external services."""
from __future__ import annotations
import tempfile, unittest
from pathlib import Path
from capability_independence.knowledge_service import resolve_corpus_file,validate_citations,LocalFirstEmbeddingRouter
from capability_independence.ledger import EvidenceLedger
from capability_independence.qdrant_store import collection_for
class FakeProvider:
    model_id="local/test"; model_sha256="a"*64
    def __init__(self,fail=False): self.fail=fail
    def embed(self,texts):
        if self.fail: raise RuntimeError("offline")
        return tuple((1.0,0.0) for _ in texts)
class SecurityTests(unittest.TestCase):
    def test_child_path_allowed(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"ok.txt"; p.write_text("ok")
            self.assertEqual(resolve_corpus_file(d,"ok.txt"),p.resolve())
    def test_traversal_and_symlink_escape_rejected(self):
        with tempfile.TemporaryDirectory() as d,tempfile.TemporaryDirectory() as out:
            (Path(out)/"secret.txt").write_text("secret")
            (Path(d)/"escape").symlink_to(Path(out)/"secret.txt")
            with self.assertRaises(ValueError): resolve_corpus_file(d,"../secret.txt")
            with self.assertRaises(ValueError): resolve_corpus_file(d,"escape")
    def test_only_real_chunk_ids_cited(self):
        good="b"*64
        self.assertEqual(validate_citations(f"Fact [[{good}]]",[good])["citations"],[good])
        with self.assertRaises(ValueError): validate_citations(f"Fact [[{'c'*64}]]",[good])
        with self.assertRaises(ValueError): validate_citations("No citation",[good])
        with self.assertRaises(ValueError): validate_citations("Malformed [[not-a-chunk]]",[good])
    def test_vector_namespaces_do_not_mix(self):
        base=collection_for("local","llama-embed",768)
        self.assertNotEqual(base,collection_for("google-genai","gemini-embedding-001",768))
        self.assertNotEqual(base,collection_for("local","llama-embed",1024))
    def test_local_first_abstains_when_cloud_disabled(self):
        with tempfile.TemporaryDirectory() as d:
            ledger=EvidenceLedger(Path(d)/"l.jsonl")
            with self.assertRaisesRegex(RuntimeError,"fallback_disabled"):
                LocalFirstEmbeddingRouter(FakeProvider(True),ledger,False).resolve(["x"])
            self.assertEqual(ledger.records()[-1]["event"]["kind"],"embedding_lane_abstain")
    def test_explicit_cloud_fallback_records_lane(self):
        with tempfile.TemporaryDirectory() as d:
            ledger=EvidenceLedger(Path(d)/"l.jsonl"); cloud=FakeProvider()
            provider,vectors=LocalFirstEmbeddingRouter(FakeProvider(True),ledger,True,lambda:cloud).resolve(["x"])
            self.assertIs(provider,cloud); self.assertEqual(vectors,((1.0,0.0),))
            self.assertEqual(ledger.records()[-1]["event"]["lane"],"cloud_opt_in")

class FakeBrain:
    model_id = "llama.cpp/test-model"
    model_sha256 = "a" * 64
    def __init__(self, response=None, fail=False):
        self.response = response
        self.fail = fail
    def health(self):
        return {"available": True, "status": 200}
    def chat(self, messages):
        if self.fail:
            raise RuntimeError("fixture_backend_down")
        return self.response

class BrainReceiptTests(unittest.TestCase):
    def _service(self, folder, brain):
        service = __import__("capability_independence.knowledge_service", fromlist=["KnowledgeService"]).KnowledgeService(
            Path(folder) / "corpus", Path(folder) / "knowledge.sqlite3",
            Path(folder) / "evidence.jsonl", llama_model_sha256="a" * 64)
        chunk_id = "b" * 64
        source_sha256 = "c" * 64
        context = {"chunk_id": chunk_id, "text": "The verified fixture fact.",
                   "citation": {"source_name": "fixture.md", "source_sha256": source_sha256,
                                "start_char": 0, "end_char": 26, "chunk_id": chunk_id},
                   "lane": "lexical"}
        service.retrieve_context = lambda query, limit: [context]
        service._llama = lambda: brain
        return service, chunk_id

    def test_real_brain_call_returns_verifiable_receipt(self):
        with tempfile.TemporaryDirectory() as folder:
            brain = FakeBrain("Fixture fact [[%s]]" % ("b" * 64))
            service, chunk_id = self._service(folder, brain)
            try:
                result = service.answer_with_citations("What is the fixture fact?")
                records = service.ledger.records()
                kinds = [record["event"]["kind"] for record in records]
                self.assertEqual(result["lane"], "local_llama_cpp")
                self.assertEqual(result["receipt"]["status"], "verified")
                self.assertEqual(result["receipt"]["model_id"], brain.model_id)
                self.assertEqual(result["receipt"]["model_identity_sha256"], brain.model_sha256)
                self.assertIn("brain_inference_started", kinds)
                self.assertIn("brain_inference_response", kinds)
                self.assertEqual(kinds[-1], "brain_answer_verified")
                self.assertEqual(result["receipt"]["record_hash"], records[-1]["record_hash"])
                self.assertEqual(records[-1]["event"]["chunk_ids"], [chunk_id])
                self.assertEqual(len(records[-1]["event"]["output_sha256"]), 64)
                self.assertTrue(service.ledger.verify())
            finally:
                service.close()

    def test_failed_inference_records_failure_and_abstains(self):
        with tempfile.TemporaryDirectory() as folder:
            service, _ = self._service(folder, FakeBrain(fail=True))
            try:
                with self.assertRaisesRegex(RuntimeError, "fallback_disabled"):
                    service.answer_with_citations("question")
                kinds = [record["event"]["kind"] for record in service.ledger.records()]
                self.assertIn("brain_inference_started", kinds)
                self.assertIn("brain_inference_failed", kinds)
                self.assertEqual(kinds[-1], "brain_lane_abstained")
                self.assertTrue(service.ledger.verify())
            finally:
                service.close()

    def test_invalid_citations_are_rejected_with_receipt(self):
        with tempfile.TemporaryDirectory() as folder:
            service, _ = self._service(folder, FakeBrain("Unsupported [[%s]]" % ("d" * 64)))
            try:
                with self.assertRaisesRegex(RuntimeError, "unverified_citations"):
                    service.answer_with_citations("question")
                kinds = [record["event"]["kind"] for record in service.ledger.records()]
                self.assertIn("brain_inference_response", kinds)
                self.assertEqual(kinds[-1], "brain_answer_rejected")
                self.assertTrue(service.ledger.verify())
            finally:
                service.close()

if __name__=="__main__": unittest.main()
