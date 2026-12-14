import base64
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from channel import (
    ManifestError, SignatureError, UpdateError, UpdateStore,
    canonical_manifest, create_manifest, sign_manifest, verify_release,
)


class SignedChannelTests(unittest.TestCase):
    def setUp(self):
        self.private = Ed25519PrivateKey.generate()
        self.public = self.private.public_key().public_bytes(
            encoding=serialization.Encoding.Raw,
            format=serialization.PublicFormat.Raw)
        self.keys = {"release-2026": self.public}
        self.payload = b"synthetic test package; never executed"
        self.manifest = create_manifest(
            product="HeavenzFire", target="desktop", channel="stable",
            version="1.2.3", sequence=7, artifact_name="desktop.pkg",
            payload=self.payload)
        self.signature = sign_manifest(self.manifest, self.private)

    def verify(self, manifest=None, signature=None, payload=None, **scope):
        args = dict(expected_product="HeavenzFire", expected_target="desktop",
                    expected_channel="stable")
        args.update(scope)
        return verify_release(manifest or self.manifest,
                              signature or self.signature,
                              self.payload if payload is None else payload,
                              self.keys, key_id="release-2026", **args)

    def test_valid_signature_and_digest(self):
        self.assertEqual(self.verify()["sequence"], 7)

    def test_tampered_payload_rejected(self):
        with self.assertRaises(ManifestError):
            self.verify(payload=self.payload + b"tamper")

    def test_tampered_manifest_rejected(self):
        changed = dict(self.manifest, sequence=8)
        with self.assertRaises(SignatureError):
            self.verify(manifest=changed)

    def test_unknown_key_rejected(self):
        with self.assertRaises(SignatureError):
            verify_release(self.manifest, self.signature, self.payload, {},
                key_id="missing", expected_product="HeavenzFire",
                expected_target="desktop", expected_channel="stable")

    def test_scope_confusion_rejected(self):
        with self.assertRaises(ManifestError):
            self.verify(expected_target="iot")

    def test_path_traversal_channel_rejected(self):
        bad = dict(self.manifest, channel="../outside")
        with self.assertRaises(ManifestError):
            self.verify(manifest=bad)

    def test_path_traversal_name_rejected(self):
        bad = dict(self.manifest, artifact_name="../evil")
        with self.assertRaises(ManifestError):
            self.verify(manifest=bad)

    def test_noncanonical_or_extra_fields_rejected(self):
        bad = dict(self.manifest, unsigned_metadata="not signed")
        with self.assertRaises(ManifestError):
            self.verify(manifest=bad)

    def test_sequence_type_rejects_bool(self):
        bad = dict(self.manifest, sequence=True)
        with self.assertRaises(ManifestError):
            self.verify(manifest=bad)

    def test_stage_activate_and_rollback(self):
        with tempfile.TemporaryDirectory() as d:
            store = UpdateStore(d)
            first = store.stage(self.manifest, self.signature, self.payload,
                self.keys, key_id="release-2026", expected_product="HeavenzFire",
                expected_target="desktop", expected_channel="stable")
            store.activate(first)
            self.assertEqual(store.active_release(), first)
            second_payload = b"second synthetic package"
            second = create_manifest(product="HeavenzFire", target="desktop",
                channel="stable", version="1.2.4", sequence=8,
                artifact_name="desktop.pkg", payload=second_payload)
            second_sig = sign_manifest(second, self.private)
            second_id = store.stage(second, second_sig, second_payload, self.keys,
                key_id="release-2026", expected_product="HeavenzFire",
                expected_target="desktop", expected_channel="stable")
            store.activate(second_id)
            self.assertEqual(store.active_release(), second_id)
            self.assertEqual(store.rollback(), first)
            self.assertEqual(store.active_release(), first)

    def test_unstaged_activation_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(UpdateError):
                UpdateStore(d).activate("desktop-stable-1-" + "0" * 16)

    def test_corrupt_state_fails_closed(self):
        with tempfile.TemporaryDirectory() as d:
            store = UpdateStore(d)
            Path(d, "state.json").write_text("{broken", encoding="utf-8")
            with self.assertRaises(UpdateError):
                store.rollback()


if __name__ == "__main__":
    unittest.main()
