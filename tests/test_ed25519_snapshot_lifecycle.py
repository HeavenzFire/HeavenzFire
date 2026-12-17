"""Snapshot freshness, integrity, monotonic reload and revocation propagation tests."""
import hashlib
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

from security.asset_guard.ed25519_snapshot_verifier import (
    ReloadingEd25519PrincipalVerifier,
)

VECTOR_PATH = Path(__file__).parents[1] / "security" / "asset_guard" / "ed25519_cross_runtime_vector.json"
NOW = 1_800_000_000_000


def vector():
    return json.loads(VECTOR_PATH.read_text(encoding="utf-8"))


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def snapshot(entries, generation=1, created_at=NOW):
    return {
        "schemaVersion": 1,
        "generation": generation,
        "createdAt": created_at,
        "entries": entries,
        "entriesSha256": hashlib.sha256(canonical(entries)).hexdigest(),
    }


def signature(item):
    import base64
    encoded = item["signature_base64url"]
    return base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4))


class Ed25519SnapshotLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.item = vector()
        self.key = self.item["trusted_key"]
        self.record = self.item["record"]
        self.payload = canonical(self.record)
        self.sig = signature(self.item)
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "public-trust.json"
        self.clock = [NOW]
        self.path.write_bytes(canonical(snapshot([self.key], 1, NOW)))
        self.verifier = ReloadingEd25519PrincipalVerifier(
            self.path, now_ms=lambda: self.clock[0], max_age_ms=10_000
        )

    def tearDown(self):
        self.tmp.cleanup()

    def verify(self, verifier=None):
        return (verifier or self.verifier).verify(
            self.record["principal_id"], self.record["key_id"],
            self.payload, self.sig,
        )

    def write(self, value):
        temporary = self.path.with_suffix(".next")
        temporary.write_bytes(canonical(value))
        os.replace(temporary, self.path)

    def test_accepts_valid_snapshot_and_exposes_generation(self):
        self.assertEqual(self.verifier.generation, 1)
        self.assertTrue(self.verify())

    def test_newer_revocation_snapshot_is_loaded_before_next_verification(self):
        revoked = dict(self.key, revoked=True)
        self.write(snapshot([revoked], 2, NOW))
        self.assertFalse(self.verify())
        self.assertEqual(self.verifier.generation, 2)

    def test_stale_snapshot_fails_closed(self):
        self.clock[0] = NOW + 10_001
        self.assertFalse(self.verify())

    def test_future_dated_snapshot_fails_closed(self):
        self.write(snapshot([self.key], 2, NOW + 5_001))
        self.assertFalse(self.verify())

    def test_generation_rollback_fails_closed(self):
        self.write(snapshot([self.key], 0 + 1, NOW))
        # Same generation with unchanged bytes is valid; advance first, then roll back.
        self.write(snapshot([dict(self.key, revoked=True)], 2, NOW))
        self.assertFalse(self.verify())
        self.write(snapshot([self.key], 1, NOW))
        self.assertFalse(self.verify())
        self.assertEqual(self.verifier.generation, 2)

    def test_generation_cannot_be_reused_for_different_contents(self):
        changed = dict(self.key, revoked=True)
        self.write(snapshot([changed], 1, NOW))
        self.assertFalse(self.verify())
        self.assertEqual(self.verifier.generation, 1)

    def test_digest_mismatch_fails_closed(self):
        bad = snapshot([self.key], 2, NOW)
        bad["entriesSha256"] = "0" * 64
        self.write(bad)
        self.assertFalse(self.verify())

    def test_duplicate_json_keys_fail_closed(self):
        self.path.write_text(
            '{"schemaVersion":1,"schemaVersion":1,"generation":2,'
            '"createdAt":1800000000000,"entries":[],"entriesSha256":"' + "0" * 64 + '"}',
            encoding="utf-8",
        )
        self.assertFalse(self.verify())

    def test_symlink_snapshot_is_rejected(self):
        real = Path(self.tmp.name) / "real.json"
        real.write_bytes(canonical(snapshot([self.key], 2, NOW)))
        self.path.unlink()
        self.path.symlink_to(real)
        self.assertFalse(self.verify())

    def test_snapshot_size_is_bounded(self):
        self.path.write_bytes(b" " * (1_048_577))
        self.assertFalse(self.verify())

    def test_invalid_clock_fails_closed(self):
        self.clock[0] = True
        self.assertFalse(self.verify())


    def test_node_published_snapshot_is_accepted_by_python_loader(self):
        script = r"""
const fs = require('node:fs');
const { Ed25519TrustRegistry } = require('./security/asset_guard/ed25519_trust_registry.cjs');
const { publishPublicRegistrySnapshot } = require('./security/asset_guard/ed25519_snapshot_publisher.cjs');
const vector = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const registry = new Ed25519TrustRegistry({
  now: () => 1800000000000,
  trustedKeys: [vector.trusted_key]
});
publishPublicRegistrySnapshot({
  registry, filePath: process.argv[1], generation: 1,
  now: () => 1800000000000
});
"""
        subprocess.run(
            ["node", "-e", script, str(self.path), str(VECTOR_PATH)],
            check=True, capture_output=True, text=True,
        )
        self.assertTrue(self.verify())
        self.assertEqual(self.verifier.generation, 1)


if __name__ == "__main__":
    unittest.main()
