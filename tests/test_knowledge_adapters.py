"""Contract tests for loopback-only embedding and Qdrant adapters.

The HTTP server here is a protocol fixture, not a live Ollama or Qdrant deployment.
"""
from __future__ import annotations
import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from capability_independence.ingest import ingest_text
from capability_independence.knowledge import (OllamaEmbeddingProvider, QdrantVectorIndex,
    chunk_document, index_chunks, vector_search)

class _State:
    collection_created=False
    last_upsert=None

class _Handler(BaseHTTPRequestHandler):
    def _send(self,status,body):
        raw=json.dumps(body).encode()
        self.send_response(status); self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(raw))); self.end_headers(); self.wfile.write(raw)
    def do_GET(self):
        if self.path=="/api/tags":
            self._send(200,{"models":[{"name":"nomic-embed-text:latest","digest":"sha256:"+"a"*64}]})
        elif self.path=="/collections/hf_test" and _State.collection_created:
            self._send(200,{"result":{"status":"green"}})
        else:self._send(404,{"status":{"error":"not found"}})
    def do_PUT(self):
        payload=json.loads(self.rfile.read(int(self.headers.get("Content-Length","0"))))
        if self.path=="/collections/hf_test":
            _State.collection_created=True; self._send(200,{"result":True})
        elif self.path=="/collections/hf_test/points?wait=true":
            _State.last_upsert=payload; self._send(200,{"result":{"status":"completed"}})
        else:self._send(404,{"error":"unknown"})
    def do_POST(self):
        payload=json.loads(self.rfile.read(int(self.headers.get("Content-Length","0"))))
        if self.path=="/api/embed":
            self._send(200,{"embeddings":[[1.0,0.0] for _ in payload["input"]]})
        elif self.path=="/collections/hf_test/points/query":
            self._send(200,{"result":{"points":[{"id":"fixture","score":0.9,"payload":{"chunk_id":"a"*64}}]}})
        else:self._send(404,{"error":"unknown"})
    def log_message(self,*_):pass

class AdapterTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server=ThreadingHTTPServer(("127.0.0.1",0),_Handler)
        cls.thread=threading.Thread(target=cls.server.serve_forever,daemon=True); cls.thread.start()
        cls.base=f"http://127.0.0.1:{cls.server.server_port}"
    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown(); cls.server.server_close(); cls.thread.join(timeout=2)
    def setUp(self):
        _State.collection_created=False; _State.last_upsert=None
    def test_ollama_embedding_request_and_model_provenance(self):
        provider=OllamaEmbeddingProvider(self.base,"nomic-embed-text:latest","a"*64)
        vectors=provider.embed(["alpha","beta"])
        self.assertEqual(vectors,((1.0,0.0),(1.0,0.0)))
        self.assertEqual(provider.model_id,"nomic-embed-text:latest")
        self.assertEqual(provider.model_sha256,"a"*64)
    def test_qdrant_collection_upsert_and_search(self):
        index=QdrantVectorIndex(self.base,"hf_test",2)
        self.assertTrue(index.ensure_collection())
        self.assertFalse(index.ensure_collection())
        index.upsert(["b"*64],[[0.25,0.75]],[{
            "source_name":"source.md","source_sha256":"c"*64,"start_char":0,"end_char":12,
            "chunker_version":"hf-char-window-v1","embedding_model_id":"nomic-embed-text:latest",
            "embedding_model_sha256":"a"*64
        }])
        self.assertEqual(_State.last_upsert["points"][0]["payload"]["chunk_id"],"b"*64)
        result=index.query_points([0.25,0.75],3)
        self.assertEqual(result[0]["score"],0.9)
        self.assertEqual(index.search([0.25,0.75],3)[0]["score"],0.9)
    def test_external_urls_and_bad_model_digests_are_rejected(self):
        with self.assertRaises(ValueError):
            OllamaEmbeddingProvider("http://example.com:11434","model","a"*64)
        with self.assertRaises(ValueError):
            OllamaEmbeddingProvider(self.base,"model","not-a-digest")
        with self.assertRaises(ValueError):
            QdrantVectorIndex("https://127.0.0.1:6333","hf_test",2)
    def test_model_manifest_digest_mismatch_fails_closed(self):
        provider=OllamaEmbeddingProvider(self.base,"missing-model","b"*64)
        with self.assertRaisesRegex(RuntimeError,"manifest_digest_mismatch"):
            provider.embed(["must not proceed"])
    def test_chunk_embedding_index_pipeline_preserves_provenance(self):
        provider=OllamaEmbeddingProvider(self.base,"nomic-embed-text:latest","a"*64)
        index=QdrantVectorIndex(self.base,"hf_test",2)
        chunks=chunk_document(ingest_text("source.md","A local evidence chunk."),max_chars=100,overlap_chars=10)
        receipt=index_chunks(chunks,provider,index)
        self.assertEqual(receipt["indexed_count"],1)
        self.assertEqual(_State.last_upsert["points"][0]["payload"]["source_name"],"source.md")
        self.assertEqual(len(vector_search("evidence",provider,index,limit=2)),1)
    def test_vector_dimensions_and_limits_are_checked(self):
        index=QdrantVectorIndex(self.base,"hf_test",2)
        with self.assertRaises(ValueError):index.upsert(["b"*64],[[1.0]],[{}])
        with self.assertRaises(ValueError):index.search([1.0],3)
        with self.assertRaises(ValueError):index.search([1.0,0.0],0)

if __name__=="__main__":unittest.main()
