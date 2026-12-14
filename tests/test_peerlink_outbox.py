import tempfile
import unittest
from pathlib import Path

from networking.peerlink_outbox import OfflineOutbox


class PeerLinkOutboxTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.queue = OfflineOutbox(Path(self.tmp.name) / "outbox.sqlite3")

    def tearDown(self):
        self.tmp.cleanup()

    def test_enqueue_and_duplicate_is_idempotent(self):
        self.assertTrue(self.queue.enqueue(
            "m-1", "peer-a", b"ciphertext", created_at=10, expires_at=100
        ))
        self.assertFalse(self.queue.enqueue(
            "m-1", "peer-a", b"replacement", created_at=11, expires_at=100
        ))
        self.assertEqual(self.queue.pending_count(peer_id="peer-a"), 1)

    def test_claim_acknowledge_and_wrong_peer_rejected(self):
        self.queue.enqueue("m-2", "peer-a", b"sealed", created_at=10, expires_at=100)
        item = self.queue.claim("peer-a", now=20)[0]
        self.assertEqual(item.attempts, 1)
        self.assertFalse(self.queue.acknowledge("m-2", peer_id="peer-b"))
        self.assertTrue(self.queue.acknowledge("m-2", peer_id="peer-a"))
        self.assertEqual(self.queue.pending_count(), 0)

    def test_lease_expiry_recovers_after_worker_crash(self):
        self.queue.enqueue("m-3", "peer-a", b"sealed", created_at=10, expires_at=100)
        first = self.queue.claim("peer-a", now=20, lease_seconds=5)[0]
        self.assertEqual(first.lease_until, 25)
        self.assertEqual(self.queue.claim("peer-a", now=24), [])
        second = self.queue.claim("peer-a", now=25)[0]
        self.assertEqual(second.message_id, "m-3")
        self.assertEqual(second.attempts, 2)

    def test_retry_respects_not_before_time(self):
        self.queue.enqueue("m-4", "peer-a", b"sealed", created_at=10, expires_at=100)
        self.queue.claim("peer-a", now=20)
        self.assertTrue(self.queue.retry(
            "m-4", peer_id="peer-a", next_attempt_at=40
        ))
        self.assertEqual(self.queue.claim("peer-a", now=39), [])
        self.assertEqual(len(self.queue.claim("peer-a", now=40)), 1)

    def test_expiry_and_invalid_inputs(self):
        self.queue.enqueue("m-5", "peer-a", b"sealed", created_at=10, expires_at=20)
        self.assertEqual(self.queue.claim("peer-a", now=20), [])
        self.assertEqual(self.queue.pending_count(), 0)
        with self.assertRaises(ValueError):
            self.queue.enqueue("m-6", "peer-a", b"x", created_at=20, expires_at=20)
        with self.assertRaises(ValueError):
            self.queue.enqueue("m-7", "peer-a", "plaintext", created_at=1, expires_at=2)

    def test_size_limit(self):
        small = OfflineOutbox(Path(self.tmp.name) / "small.sqlite3", max_message_bytes=3)
        with self.assertRaises(ValueError):
            small.enqueue("m-8", "peer-a", b"four", created_at=1, expires_at=2)


if __name__ == "__main__":
    unittest.main()
