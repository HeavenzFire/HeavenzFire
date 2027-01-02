"""Privacy and provenance tests for browser metadata ingestion."""
import tempfile,unittest
from pathlib import Path
from capability_independence.browser_observability import normalize_browser_observation,ingest_browser_observation
from capability_independence.ledger import EvidenceLedger
from capability_independence.knowledge import KnowledgeStore
from capability_independence.knowledge_service import KnowledgeService
def sample():
 return {"tabId":7,"origin":"https://example.test","title":"Status","observedAt":"2027-01-02T13:00:00Z","document":{"readyState":"complete","visibilityState":"visible"},"storage":{"usageBytes":1200,"quotaBytes":9000,"indexedDbCount":2,"serviceWorkerCount":1,"serviceWorkerControlled":True},"resources":{"byType":[{"type":"script","count":4,"durationMs":800}]}}
class BrowserObservationTests(unittest.TestCase):
 def test_normalizes_metadata_without_sensitive_values(self):
  v=normalize_browser_observation(sample());self.assertEqual(v["metadata"]["origin"],"https://example.test");self.assertNotIn("resource_url",v["content"]);self.assertEqual(v["metadata"]["storage"]["indexedDbCount"],2)
 def test_rejects_path_query_fragment_and_credentials(self):
  for origin in ("https://example.test/path","https://example.test/?token=x","https://u:p@example.test","file:///tmp/a"):
   with self.subTest(origin=origin):
    d=sample();d["origin"]=origin
    with self.assertRaises(ValueError):normalize_browser_observation(d)
 def test_rejects_unknown_fields(self):
  d=sample();d["cookies"]=["session=secret"]
  with self.assertRaisesRegex(ValueError,"unknown_fields"):normalize_browser_observation(d)
 def test_rejects_invalid_storage_and_resource_values(self):
  d=sample();d["storage"]["usageBytes"]=10000
  with self.assertRaisesRegex(ValueError,"usage_exceeds"):normalize_browser_observation(d)
  d=sample();d["resources"]["byType"][0]["url"]="https://secret"
  with self.assertRaisesRegex(ValueError,"resource_type_entry"):normalize_browser_observation(d)
 def test_ingestion_writes_knowledge_and_hash_ledger_receipt(self):
  with tempfile.TemporaryDirectory() as tmp:
   service=KnowledgeService(Path(tmp)/'corpus',Path(tmp)/'knowledge.sqlite3',Path(tmp)/'evidence.jsonl')
   try:
    result=service.ingest_browser_observation(sample())
    self.assertEqual(result['receipt']['chunk_count'],1)
    self.assertEqual(service.store.counts(),{'documents':1,'chunks':1})
    self.assertTrue(service.ledger.verify())
    self.assertEqual(service.ledger.records()[-1]['event']['kind'],'browser_observation_ingested')
   finally:service.close()
if __name__=="__main__":unittest.main()
