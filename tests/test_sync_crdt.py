import tempfile
import unittest
from pathlib import Path

from unified_field.sync import (
    AuthenticationError, EncryptedEnvelope, Operation, SyncStore
)


class FakePeer:
    def __init__(self):
        self.remote = []
        self.push_calls = 0
    def pull(self, since=None):
        return list(self.remote)
    def push(self, operations):
        self.push_calls += 1
        known = {op.op_id for op in self.remote}
        self.remote.extend(op for op in operations if op.op_id not in known)
        return {op.op_id for op in operations}


class SyncCRDTTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.a = SyncStore(Path(self.tmp.name) / "a.db", "device-a")
        self.b = SyncStore(Path(self.tmp.name) / "b.db", "device-b")
        self.key = b"k" * 32
    def tearDown(self):
        self.a.close(); self.b.close(); self.tmp.cleanup()

    def test_offline_queue_persists_and_does_not_call_transport(self):
        op = self.a.put("draft", {"body": "saved offline"})
        peer = FakePeer()
        result = self.a.sync_once("peer", peer, online=False)
        self.assertEqual(result, {"online": False, "pulled": 0, "pushed": 0})
        self.assertEqual(peer.push_calls, 0)
        self.assertEqual(self.a.pending("peer")[0].op_id, op.op_id)

    def test_merge_converges_independent_updates(self):
        left = self.a.put("shared", "A")
        right = self.b.put("shared", "B")
        self.a.merge([right]); self.b.merge([left])
        self.assertEqual(self.a.snapshot(), self.b.snapshot())

    def test_lww_tombstone_wins_and_old_update_cannot_resurrect(self):
        old = Operation("old", "a", 1, "x", "value", False)
        tombstone = Operation("del", "b", 2, "x", None, True)
        self.a.merge([tombstone, old])
        self.assertIsNone(self.a.get("x"))
        self.assertEqual(self.a.merge([old]), 0)

    def test_duplicate_operations_are_idempotent(self):
        op = self.a.put("x", 1)
        self.assertEqual(self.b.merge([op, op]), 1)
        self.assertEqual(self.b.get("x"), 1)

    def test_encrypted_round_trip_and_tamper_rejection(self):
        op = self.a.put("secret", "never plaintext in envelope")
        token = self.a.export_encrypted([op], self.key)
        self.assertNotIn("never plaintext", token)
        self.b.import_encrypted(token, self.key)
        self.assertEqual(self.b.get("secret"), "never plaintext in envelope")
        raw = bytearray(__import__("base64").urlsafe_b64decode(token.encode("ascii")))
        raw[-1] ^= 1
        altered = __import__("base64").urlsafe_b64encode(raw).decode("ascii")
        with self.assertRaises(AuthenticationError):
            EncryptedEnvelope.open(altered, self.key)

    def test_wrong_key_rejected(self):
        token = EncryptedEnvelope.seal(b"payload", self.key)
        with self.assertRaises(AuthenticationError):
            EncryptedEnvelope.open(token, b"z" * 32)

    def test_sync_pulls_before_push_and_acknowledges(self):
        remote = Operation("remote-op", "peer", 4, "remote", "value")
        peer = FakePeer(); peer.remote.append(remote)
        self.a.put("local", "value")
        result = self.a.sync_once("peer-1", peer, online=True)
        self.assertEqual(result["pulled"], 1)
        self.assertEqual(self.a.get("remote"), "value")
        self.assertEqual(self.a.pending("peer-1"), [])
        self.assertEqual(result["pushed"], 1)

    def test_lamport_clock_advances_after_remote_merge(self):
        self.a.merge([Operation("remote", "peer", 30, "r", 1)])
        self.assertGreater(self.a.put("local", 2).counter, 30)


if __name__ == "__main__":
    unittest.main()
