import json, tempfile, unittest
from pathlib import Path
from sovereign_wiring.server import EventLedger, FractalRouter, SophiaHandshake, LocalBridge, GitHubPoller

KEY = b"k" * 32

class LedgerTests(unittest.TestCase):
    def test_append_and_verify_chain(self):
        with tempfile.TemporaryDirectory() as d:
            ledger = EventLedger(Path(d)/"events.jsonl", KEY)
            a = ledger.append({"schema":"heavenzfire.event.v1","kind":"one"})
            b = ledger.append({"schema":"heavenzfire.event.v1","kind":"two"})
            self.assertEqual(b["previous_hash"], a["record_hash"])
            self.assertEqual(ledger.verify()["records"], 2)
    def test_reject_wrong_schema(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):
                EventLedger(Path(d)/"e.jsonl", KEY).append({"schema":"wrong"})
    def test_detect_tampering(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/"events.jsonl"; ledger=EventLedger(path,KEY)
            ledger.append({"schema":"heavenzfire.event.v1","kind":"original"})
            row=json.loads(path.read_text()); row["event"]["kind"]="altered"
            path.write_text(json.dumps(row)+"\n")
            with self.assertRaises(ValueError): ledger.verify()

class RoutingTests(unittest.TestCase):
    def test_scale_hierarchy_and_default_deny(self):
        plan=FractalRouter().route({"tier":"nano","capabilities":["read"]})
        self.assertEqual(plan["parent_tier"],"micro")
        self.assertEqual(plan["child_tier"],"quantum")
        self.assertEqual(plan["policy"],"inherit-deny-by-default")
        self.assertEqual(plan["execution"],"not-dispatched")
    def test_unknown_tier_rejected(self):
        with self.assertRaises(ValueError): FractalRouter().route({"tier":"galactic"})

class HandshakeTests(unittest.TestCase):
    def test_handshake_validates_and_detects_tampering(self):
        hs=SophiaHandshake(KEY); packet=hs.issue()
        self.assertTrue(hs.verify(packet))
        packet["nonce"]="changed"
        self.assertFalse(hs.verify(packet))

class BoundaryTests(unittest.TestCase):
    def test_bridge_rejects_non_loopback(self):
        with self.assertRaises(ValueError): LocalBridge("https://example.com/health")
    def test_poller_rejects_main(self):
        with self.assertRaises(ValueError): GitHubPoller("owner/repo","main","token",KEY)
        with self.assertRaises(ValueError): GitHubPoller("owner/repo","master","token",KEY)
    def test_inbox_acknowledgement_is_durable(self):
        with tempfile.TemporaryDirectory() as d:
            state=Path(d)/"poller.sqlite3"
            first=GitHubPoller("owner/repo","worker/test","token",KEY,state_path=state)
            first.acknowledge("blob-123")
            first.db.close()
            second=GitHubPoller("owner/repo","worker/test","token",KEY,state_path=state)
            found=second.db.execute("SELECT 1 FROM processed_blobs WHERE sha=?",("blob-123",)).fetchone()
            self.assertIsNotNone(found)
            second.db.close()

if __name__ == "__main__": unittest.main()
