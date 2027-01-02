"""Mocked integration tests for Docling and in-memory Qdrant query_points."""
from __future__ import annotations
import tempfile
import unittest
from pathlib import Path
from capability_independence.docling_parser import parse_document
from capability_independence.ingest import ingest_text
from capability_independence.knowledge import chunk_document,index_chunks,vector_search
from capability_independence.llama_client import LlamaCppClient

class FakeDoc:
    def export_to_markdown(self):
        return "# parsed fixture\n\nDocling conversion fixture."
class FakeConverter:
    def convert(self,path):
        return type("Result",(),{"document":FakeDoc()})()
class DeterministicEmbedding:
    model_id="fixture/embed"
    model_sha256="d"*64
    def embed(self,texts):
        return tuple((float(len(t)),1.0) for t in texts)
class InMemoryQdrant:
    def __init__(self):
        self.points={}
    def upsert(self,ids,vectors,metadata):
        for cid,vector,payload in zip(ids,vectors,metadata):
            self.points[cid]={"vector":tuple(vector),"payload":payload}
    def query_points(self,vector,limit=5):
        def score(point):
            return sum(a*b for a,b in zip(vector,point["vector"]))
        rows=({"id":cid,"score":score(p),"payload":p["payload"]} for cid,p in self.points.items())
        return sorted(rows,key=lambda x:-x["score"])[:limit]
    def search(self,vector,limit,filters=None):
        return self.query_points(vector,limit)

class IntegrationTests(unittest.TestCase):
    def test_docling_converter_fixture(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/"fixture.pdf"
            path.write_bytes(b"%PDF-fixture")
            self.assertIn("Docling conversion fixture",parse_document(path,FakeConverter()))
    def test_llama_client_rejects_non_loopback(self):
        with self.assertRaises(ValueError):
            LlamaCppClient("http://example.com:8080","m","a"*64)
    def test_in_memory_upsert_and_query_points(self):
        doc=ingest_text("fixture.md","A copper heron remembers amber stars. " * 5)
        chunks=chunk_document(doc,100,10)
        embedding=DeterministicEmbedding()
        qdrant=InMemoryQdrant()
        receipt=index_chunks(chunks,embedding,qdrant)
        self.assertEqual(receipt["indexed_count"],len(chunks))
        result=vector_search("copper heron",embedding,qdrant,limit=2)
        self.assertTrue(result)
        self.assertTrue(all("chunk_id" in item["payload"] for item in result))
if __name__=="__main__":
    unittest.main()
