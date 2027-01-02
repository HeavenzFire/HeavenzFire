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
if __name__=="__main__": unittest.main()
