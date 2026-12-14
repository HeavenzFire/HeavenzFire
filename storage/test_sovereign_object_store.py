"""Synthetic-fixture tests for the sovereign object store."""
import tempfile
import unittest
from pathlib import Path

from cryptography.exceptions import InvalidTag

from storage.sovereign_object_store import (
    IntegrityError,
    SovereignObjectStore,
    StorageError,
)


class SovereignObjectStoreTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.key = bytes(range(32))
        self.store = SovereignObjectStore(self.root / "vault", self.key)

    def test_put_get_and_vault_scoped_content_address(self):
        object_id = self.store.put(b"synthetic fixture")
        self.assertEqual(len(object_id), 64)
        self.assertEqual(self.store.get(object_id), b"synthetic fixture")
        self.assertEqual(self.store.put(b"synthetic fixture"), object_id)
        self.assertEqual(self.store.list_ids(), [object_id])

    def test_objects_are_not_plaintext_at_rest(self):
        fixture = b"distinctive synthetic plaintext"
        object_id = self.store.put(fixture)
        raw = self.store._path_for(object_id).read_bytes()
        self.assertNotIn(fixture, raw)
        self.assertTrue(raw.startswith(b"HFOS1"))

    def test_wrong_key_fails_authentication(self):
        object_id = self.store.put(b"fixture")
        other = SovereignObjectStore(self.root / "other", b"x" * 32)
        with self.assertRaises(IntegrityError):
            other._decode(object_id, self.store._path_for(object_id).read_bytes())

    def test_corrupt_object_is_detected(self):
        object_id = self.store.put(b"fixture")
        path = self.store._path_for(object_id)
        damaged = bytearray(path.read_bytes())
        damaged[-1] ^= 0x01
        path.write_bytes(damaged)
        with self.assertRaises(IntegrityError):
            self.store.get(object_id)

    def test_backup_restore_round_trip(self):
        first = self.store.put(b"alpha")
        second = self.store.put(b"beta")
        backup = self.root / "vault.hfb"
        self.store.backup(backup)
        backup_bytes = backup.read_bytes()
        self.assertNotIn(b"alpha", backup_bytes)
        restored = SovereignObjectStore.restore_backup(
            backup, self.root / "restored", self.key
        )
        self.assertEqual(restored.list_ids(), sorted([first, second]))
        self.assertEqual(restored.get(first), b"alpha")
        self.assertEqual(restored.get(second), b"beta")

    def test_wrong_key_cannot_restore_backup(self):
        self.store.put(b"fixture")
        backup = self.store.backup(self.root / "vault.hfb")
        with self.assertRaises(IntegrityError):
            SovereignObjectStore.restore_backup(
                backup, self.root / "bad-restore", b"z" * 32
            )

    def test_restore_refuses_nonempty_destination(self):
        self.store.put(b"fixture")
        backup = self.store.backup(self.root / "vault.hfb")
        destination = self.root / "occupied"
        destination.mkdir()
        (destination / "keep.txt").write_text("keep")
        with self.assertRaises(StorageError):
            SovereignObjectStore.restore_backup(backup, destination, self.key)
        self.assertEqual((destination / "keep.txt").read_text(), "keep")

    def test_delete_and_missing_object(self):
        object_id = self.store.put(b"fixture")
        self.assertTrue(self.store.delete(object_id))
        self.assertFalse(self.store.delete(object_id))
        with self.assertRaises(KeyError):
            self.store.get(object_id)


if __name__ == "__main__":
    unittest.main()
