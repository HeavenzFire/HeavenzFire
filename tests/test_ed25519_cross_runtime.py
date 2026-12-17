"""Cross-runtime Ed25519 protocol tests using synthetic keys and payloads."""
import base64
import json
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from security.asset_guard.ed25519_principal_verifier import Ed25519PrincipalVerifier
from security.pediatric_fap.asset_guard import (
    CoordinatorStore, Decision, SignedAuthorization, authorization_payload,
)


VECTOR_PATH = Path(__file__).parents[1] / "security" / "asset_guard" / "ed25519_cross_runtime_vector.json"
NOW_MS = 1_800_000_000_000


def vector():
    return json.loads(VECTOR_PATH.read_text(encoding="utf-8"))


def record_from_vector(item):
    fields = dict(item["record"])
    fields.pop("schema")
    fields["signature_hex"] = ""
    return SignedAuthorization(**fields)


def signature_bytes(item):
    encoded = item["signature_base64url"]
    return base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4))


class Ed25519CrossRuntimeTests(unittest.TestCase):
    def test_python_payload_bytes_match_shared_node_canonicalization_vector(self):
        item = vector()
        record = record_from_vector(item)
        payload = authorization_payload(record)
        expected = json.dumps(
            item["record"], sort_keys=True, separators=(",", ":"),
            ensure_ascii=False, allow_nan=False,
        ).encode("utf-8")
        self.assertEqual(payload, expected)

    def test_python_verifies_node_registry_export_and_shared_signature(self):
        item = vector()
        verifier = Ed25519PrincipalVerifier([item["trusted_key"]], now_ms=lambda: NOW_MS)
        record = record_from_vector(item)
        self.assertTrue(verifier.verify(
            record.principal_id, record.key_id,
            authorization_payload(record), signature_bytes(item),
        ))

    def test_ed25519_verifier_is_consumed_by_python_authorization_store(self):
        item = vector()
        record = record_from_vector(item)
        signature = signature_bytes(item)
        signed = replace(record, signature_hex=signature.hex())
        verifier = Ed25519PrincipalVerifier([item["trusted_key"]], now_ms=lambda: NOW_MS)
        expected_scope = {
            "subject_id": signed.subject_id,
            "action": signed.action,
            "resource_digest": signed.resource_digest,
            "policy_digest": signed.policy_digest,
        }
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            decision = store.authorize(
                signed, verifier.verify, expected_scope, now=1_800_000_000
            )
            self.assertEqual(decision, Decision.ALLOW)
            self.assertTrue(store.verify_ledger()["valid"])

    def test_ed25519_verifier_authorizes_two_distinct_principals_in_python(self):
        from cryptography.hazmat.primitives import serialization

        private_keys = {
            "guardian-a": Ed25519PrivateKey.from_private_bytes(bytes([0x31]) * 32),
            "guardian-b": Ed25519PrivateKey.from_private_bytes(bytes([0x72]) * 32),
        }
        trusted = []
        for principal_id, private_key in private_keys.items():
            public_pem = private_key.public_key().public_bytes(
                serialization.Encoding.PEM,
                serialization.PublicFormat.SubjectPublicKeyInfo,
            ).decode("ascii")
            trusted.append({
                "principalId": principal_id,
                "keyId": principal_id + "-key-1",
                "publicKey": public_pem,
                "validFrom": NOW_MS - 100_000,
                "validUntil": NOW_MS + 100_000,
                "revoked": False,
            })
        verifier = Ed25519PrincipalVerifier(trusted, now_ms=lambda: NOW_MS)
        records = []
        for index, (principal_id, private_key) in enumerate(private_keys.items()):
            unsigned = SignedAuthorization(
                decision=1, subject_id="synthetic-dual-subject",
                action="pediatric.award.authorization",
                resource_digest="c" * 64, policy_digest="d" * 64,
                issuer_id="synthetic-dual-issuer", principal_id=principal_id,
                key_id=principal_id + "-key-1", nonce=f"dual-nonce-{index}",
                issued_at=1_799_999_990, expires_at=1_800_000_300,
                signature_hex="",
            )
            records.append(replace(
                unsigned,
                signature_hex=private_key.sign(authorization_payload(unsigned)).hex(),
            ))
        scope = {
            "subject_id": "synthetic-dual-subject",
            "action": "pediatric.award.authorization",
            "resource_digest": "c" * 64,
            "policy_digest": "d" * 64,
        }
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "dual.sqlite")
            self.assertEqual(
                store.authorize_dual(records, verifier.verify, scope, now=1_800_000_000),
                Decision.ALLOW,
            )
            self.assertTrue(store.verify_ledger()["valid"])
            relabeled = [records[0], replace(records[1], principal_id="guardian-a")]
            self.assertEqual(
                store.authorize_dual(relabeled, verifier.verify, scope, now=1_800_000_000),
                Decision.DENY,
            )

    def test_ed25519_dual_approval_is_required_for_atomic_task_claim(self):
        from cryptography.hazmat.primitives import serialization

        private_keys = {
            "claim-guardian-a": Ed25519PrivateKey.from_private_bytes(bytes([0x21]) * 32),
            "claim-guardian-b": Ed25519PrivateKey.from_private_bytes(bytes([0x62]) * 32),
        }
        trusted = []
        for principal_id, private_key in private_keys.items():
            public_pem = private_key.public_key().public_bytes(
                serialization.Encoding.PEM,
                serialization.PublicFormat.SubjectPublicKeyInfo,
            ).decode("ascii")
            trusted.append({
                "principalId": principal_id,
                "keyId": principal_id + "-key-1",
                "publicKey": public_pem,
                "validFrom": NOW_MS - 100_000,
                "validUntil": NOW_MS + 100_000,
                "revoked": False,
            })
        verifier = Ed25519PrincipalVerifier(trusted, now_ms=lambda: NOW_MS)
        records = []
        for index, (principal_id, private_key) in enumerate(private_keys.items()):
            unsigned = SignedAuthorization(
                decision=1, subject_id="synthetic-claim-subject",
                action="pediatric.award.authorization",
                resource_digest="e" * 64, policy_digest="f" * 64,
                issuer_id="synthetic-claim-issuer", principal_id=principal_id,
                key_id=principal_id + "-key-1", nonce=f"claim-ed25519-{index}",
                issued_at=1_799_999_990, expires_at=1_800_000_300,
                signature_hex="",
            )
            records.append(replace(
                unsigned,
                signature_hex=private_key.sign(authorization_payload(unsigned)).hex(),
            ))
        scope = {
            "subject_id": "synthetic-claim-subject",
            "action": "pediatric.award.authorization",
            "resource_digest": "e" * 64,
            "policy_digest": "f" * 64,
        }
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "claim.sqlite")
            store.submit_task(
                "ed25519-claim-idem", "synthetic task", "ed25519-claim-task",
                authorization_required=True,
            )
            decision, lease = store.authorize_and_claim(
                records, verifier.verify, scope, "ed25519-claim-task",
                "synthetic-worker", now=1_800_000_000, lease_seconds=60,
            )
            self.assertEqual(decision, Decision.ALLOW)
            self.assertIsNotNone(lease)
            self.assertEqual(lease.worker_id, "synthetic-worker")
            replay_decision, replay_lease = store.authorize_and_claim(
                records, verifier.verify, scope, "ed25519-claim-task",
                "second-worker", now=1_800_000_061, lease_seconds=60,
            )
            self.assertEqual(replay_decision, Decision.DENY)
            self.assertIsNone(replay_lease)
            self.assertTrue(store.verify_ledger()["valid"])

    def test_python_signing_matches_the_node_signature_vector(self):
        item = vector()
        seed = bytes.fromhex(item["test_only_private_seed_hex"])
        private_key = Ed25519PrivateKey.from_private_bytes(seed)
        signature = private_key.sign(authorization_payload(record_from_vector(item)))
        self.assertEqual(signature, signature_bytes(item))

    def test_wrong_principal_tampering_revocation_and_expiry_fail_closed(self):
        item = vector()
        record = record_from_vector(item)
        payload = authorization_payload(record)
        signature = signature_bytes(item)
        verifier = Ed25519PrincipalVerifier([item["trusted_key"]], now_ms=lambda: NOW_MS)
        self.assertFalse(verifier.verify("other-principal", record.key_id, payload, signature))
        self.assertFalse(verifier.verify(record.principal_id, record.key_id, payload + b"x", signature))
        revoked = dict(item["trusted_key"], revoked=True)
        self.assertFalse(Ed25519PrincipalVerifier([revoked], now_ms=lambda: NOW_MS).verify(
            record.principal_id, record.key_id, payload, signature
        ))
        expired = Ed25519PrincipalVerifier(
            [item["trusted_key"]], now_ms=lambda: item["trusted_key"]["validUntil"]
        )
        self.assertFalse(expired.verify(record.principal_id, record.key_id, payload, signature))

    def test_public_registry_snapshot_can_be_loaded_from_json_file(self):
        item = vector()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "public-registry.json"
            path.write_text(json.dumps([item["trusted_key"]]), encoding="utf-8")
            verifier = Ed25519PrincipalVerifier.from_json_file(path, now_ms=lambda: NOW_MS)
            record = record_from_vector(item)
            self.assertTrue(verifier.verify(
                record.principal_id, record.key_id,
                authorization_payload(record), signature_bytes(item),
            ))

    def test_registry_rejects_empty_duplicate_and_malformed_trust(self):
        item = vector()
        with self.assertRaises(ValueError):
            Ed25519PrincipalVerifier([], now_ms=lambda: NOW_MS)
        with self.assertRaises(ValueError):
            Ed25519PrincipalVerifier(
                [item["trusted_key"], item["trusted_key"]], now_ms=lambda: NOW_MS
            )
        malformed = dict(item["trusted_key"], validUntil=True)
        with self.assertRaises(ValueError):
            Ed25519PrincipalVerifier([malformed], now_ms=lambda: NOW_MS)


if __name__ == "__main__":
    unittest.main()
