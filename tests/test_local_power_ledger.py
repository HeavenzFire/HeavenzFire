import json
import tempfile
import unittest
from pathlib import Path
from tools.sovereignty.local_power_ledger import append_entry, normalize_snapshot, read_chain, verify, diff_labels

def fixture(label,count):
    return {
      "schema":"guardian-meta-ai-studio-capture.v1","label":label,
      "capturedAt":"2026-12-22T12:00:00Z","pageOrigin":"https://example.test",
      "privacySignals":{"globalPrivacyControl":True},
      "storageKeyNames":{"localStorage":{"targetKeysPresent":{"wd":True,"private@example.test":True}},
                         "sessionStorage":{"targetKeysPresent":{"mutex_banzai":False}}},
      "resourceRequests":{"endpointInitiatorCounts":{
        "https://example.test/path|script":count,
        "https://example.test/path?secret=do-not-import|fetch":9}}
    }

class LocalPowerLedgerTests(unittest.TestCase):
    def test_normalize_allowlists_metadata_and_redacts(self):
        record=normalize_snapshot(fixture("baseline",2))
        self.assertEqual(record["scope"],"own_session")
        self.assertEqual(record["consent_context"]["gpc_state"],"on")
        self.assertEqual([x["field_name"] for x in record["field_observations"]],["wd"])
        self.assertEqual(len(record["endpoint_observations"]),1)
        self.assertNotIn("secret",json.dumps(record))
        self.assertIn("size is unknown"," ".join(record["limitations"]))

    def test_append_and_verify_chain(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"ledger.jsonl"
            append_entry(path,normalize_snapshot(fixture("before",1)))
            append_entry(path,normalize_snapshot(fixture("after",3)))
            self.assertTrue(verify(path)["valid"])
            self.assertEqual(verify(path)["entry_count"],2)
            self.assertEqual(len(read_chain(path)),2)

    def test_tampering_detected(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"ledger.jsonl"
            append_entry(path,normalize_snapshot(fixture("baseline",1)))
            item=json.loads(path.read_text())
            item["record"]["endpoint_observations"][0]["count"]=999
            path.write_text(json.dumps(item)+"\n")
            with self.assertRaisesRegex(ValueError,"entry hash mismatch"): read_chain(path)

    def test_diff_counts_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"ledger.jsonl"
            append_entry(path,normalize_snapshot(fixture("before",1)))
            append_entry(path,normalize_snapshot(fixture("after",4)))
            self.assertEqual(diff_labels(path,"before","after")[0]["delta"],3)

if __name__=="__main__": unittest.main()
