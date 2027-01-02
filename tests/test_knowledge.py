"""Tests for deterministic local knowledge ingestion and lexical retrieval."""
from __future__ import annotations
import tempfile,unittest
from pathlib import Path
from capability_independence.ingest import ingest_text
from capability_independence.knowledge import KnowledgeStore,chunk_document
from capability_independence.ledger import EvidenceLedger
class ChunkTests(unittest.TestCase):
 def test_stable_ids_and_exact_spans(self):
  d=ingest_text("guide.md","alpha beta gamma delta "*30); a=chunk_document(d,120,20)
  self.assertEqual(a,chunk_document(d,120,20)); self.assertGreater(len(a),1)
  for c in a:self.assertEqual(d.text[c.start_char:c.end_char],c.text)
 def test_invalid_settings(self):
  d=ingest_text("empty.txt","")
  with self.assertRaises(ValueError):chunk_document(d,32)
  with self.assertRaises(ValueError):chunk_document(d,64,64)
 def test_empty(self):self.assertEqual(chunk_document(ingest_text("empty.txt","")),())
class StoreTests(unittest.TestCase):
 def test_ingest_search_citation_ledger_and_restart(self):
  with tempfile.TemporaryDirectory() as d:
   db=Path(d)/"knowledge.sqlite3"; ledger=EvidenceLedger(Path(d)/"evidence.jsonl")
   doc=ingest_text("retrieval.md","A local knowledge fabric preserves evidence provenance. Qdrant can provide vector retrieval. A deterministic lexical index provides a dependency-free baseline.")
   with KnowledgeStore(db,ledger) as s:
    receipt=s.ingest(doc,90,10); self.assertGreater(receipt["chunk_count"],1)
    results=s.search("vector retrieval",3); self.assertTrue(results); self.assertIn("vector retrieval",results[0].text.casefold())
    c=results[0].citation; self.assertEqual(c["source_sha256"],doc.content_sha256)
    self.assertEqual(s.get_chunk(results[0].chunk_id).text,results[0].text)
    self.assertIsNone(s.get_chunk("0"*64))
    self.assertEqual(doc.text[c["start_char"]:c["end_char"]],results[0].text); self.assertTrue(ledger.verify())
   with KnowledgeStore(db) as s:
    self.assertEqual(s.counts(),{"documents":1,"chunks":receipt["chunk_count"]})
    self.assertEqual(s.search("vector retrieval")[0].chunk_id,results[0].chunk_id)
 def test_idempotent_reingestion(self):
  with tempfile.TemporaryDirectory() as d:
   doc=ingest_text("same.txt","repeatable evidence content "*10)
   with KnowledgeStore(Path(d)/"k.db") as s:
    a=s.ingest(doc,80,8); self.assertEqual(a,s.ingest(doc,80,8))
    self.assertEqual(s.counts(),{"documents":1,"chunks":a["chunk_count"]})
 def test_bad_digest_rejected(self):
  with tempfile.TemporaryDirectory() as d:
   doc=ingest_text("bad.txt","actual content"); object.__setattr__(doc,"content_sha256","0"*64)
   with KnowledgeStore(Path(d)/"k.db") as s:
    with self.assertRaisesRegex(ValueError,"digest_mismatch"):s.ingest(doc)
 def test_invalid_search_rejected(self):
  with tempfile.TemporaryDirectory() as d:
   with KnowledgeStore(Path(d)/"k.db") as s:
    for q,n in (("",5),("hello",0),("hello",101)):
     with self.subTest(q=q,n=n),self.assertRaises(ValueError):s.search(q,n)
if __name__=="__main__":unittest.main()
