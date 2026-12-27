import hashlib
import json
import tempfile
import threading
import time
import unittest
from dataclasses import replace
from pathlib import Path

from independence.protocol import (
    AuthorizationError,
    CausalDependencyError,
    CoordinatorKey,
    CoordinatorKeyring,
    CoordinatorProof,
    DuplicatePacketError,
    Ledger,
    LedgerError,
    IntegrityError,
    LogicalClock,
    LogicalTimestamp,
    Packet,
    SideEffectClass,
    issue_coordinator_proof,
    payload_digest,
)


def packet(message_id="m-1", *, producer="worker-a", counter=1,
           parents=(), payload=None, idempotency_key=None,
           side_effect=SideEffectClass.READ_ONLY):
    return Packet.build(
        message_id=message_id,
        producer_id=producer,
        schema_id="heavenzfire.event",
        schema_version=1,
        parents=tuple(parents),
        clock=LogicalTimestamp(counter=counter, node_id=producer),
        payload={"value": 1} if payload is None else payload,
        auth_context_ref="authz:case-1",
        idempotency_key=idempotency_key or f"idem:{message_id}",
        side_effect=side_effect,
    )


class CanonicalPacketTests(unittest.TestCase):
    def test_payload_digest_is_stable_across_mapping_order(self):
        self.assertEqual(payload_digest({"b": 2, "a": 1}),
                         payload_digest({"a": 1, "b": 2}))

    def test_packet_serialization_is_canonical(self):
        left = packet(payload={"b": 2, "a": 1})
        right = packet(payload={"a": 1, "b": 2})
        self.assertEqual(left.canonical_bytes(), right.canonical_bytes())

    def test_packet_round_trip(self):
        original = packet()
        self.assertEqual(Packet.from_dict(original.to_dict()), original)

    def test_payload_digest_mismatch_is_rejected(self):
        value = packet().to_dict()
        value["payload"]["value"] = 999
        with self.assertRaises(LedgerError):
            Packet.from_dict(value)

    def test_non_json_nan_payload_is_rejected(self):
        with self.assertRaises(LedgerError):
            packet(payload={"bad": float("nan")})

    def test_invalid_version_and_duplicate_parents_are_rejected(self):
        with self.assertRaises(LedgerError):
            Packet.build(
                message_id="bad", producer_id="worker-a", schema_id="event",
                schema_version=0, parents=(),
                clock=LogicalTimestamp(1, "worker-a"), payload={},
                auth_context_ref="authz:x", idempotency_key="idem:bad",
                side_effect=SideEffectClass.READ_ONLY,
            )
        with self.assertRaises(LedgerError):
            packet(parents=("parent-1", "parent-1"))


class LogicalClockTests(unittest.TestCase):
    def test_tick_is_monotonic(self):
        clock = LogicalClock("node-a")
        self.assertEqual([clock.tick().counter for _ in range(3)], [1, 2, 3])

    def test_observe_advances_past_remote_counter(self):
        clock = LogicalClock("node-a")
        clock.tick()
        observed = clock.observe(LogicalTimestamp(8, "node-b"))
        self.assertEqual(observed.counter, 9)

    def test_concurrent_ticks_are_unique_and_monotonic(self):
        clock = LogicalClock("node-a")
        values = []
        lock = threading.Lock()

        def run():
            local = [clock.tick().counter for _ in range(250)]
            with lock:
                values.extend(local)

        threads = [threading.Thread(target=run) for _ in range(8)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(len(values), 2000)
        self.assertEqual(sorted(values), list(range(1, 2001)))


class TransactionalLedgerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = str(Path(self.temp.name) / "events.sqlite3")
        self.now = int(time.time())
        self.key = CoordinatorKey(
            key_id="coordinator-key-v1",
            coordinator_id="coordinator-1",
            secret=b"test-only-secret-material-32-bytes-minimum!!",
        )
        self.keyring = CoordinatorKeyring([self.key], max_ttl_seconds=300, clock_skew_seconds=5)
        self.ledger = Ledger(self.path, coordinator_id="coordinator-1", keyring=self.keyring)
        self._nonce_counter = 0

    def tearDown(self):
        self.ledger.close()
        self.temp.cleanup()

    def proof_for(self, pkt, *, key=None, nonce=None, issued_at=None, expires_at=None):
        self._nonce_counter += 1
        return issue_coordinator_proof(
            key or self.key,
            message_id=pkt.message_id,
            idempotency_key=pkt.idempotency_key,
            packet_sha256=hashlib.sha256(pkt.canonical_bytes()).hexdigest(),
            issued_at=self.now if issued_at is None else issued_at,
            expires_at=self.now + 120 if expires_at is None else expires_at,
            nonce=nonce or f"nonce-{self._nonce_counter}",
        )

    def commit(self, pkt, *, actor_id="coordinator-1", failpoint=None, proof=None, now=None):
        credential = proof or self.proof_for(pkt)
        return self.ledger.append(
            pkt, actor_id=actor_id, coordinator_proof=credential,
            now=self.now if now is None else now, failpoint=failpoint,
        )

    def test_only_coordinator_can_commit(self):
        with self.assertRaises(AuthorizationError):
            self.commit(packet(), actor_id="worker-a")
        self.assertEqual(self.ledger.count(), 0)


    def test_worker_key_cannot_spoof_coordinator_actor_id(self):
        worker_key = CoordinatorKey(
            key_id="worker-key-v1",
            coordinator_id="worker-a",
            secret=b"worker-test-secret-material-32-bytes-minimum!!",
        )
        self.keyring.add_key(worker_key)
        pkt = packet(message_id="worker-spoof", producer="worker-a", counter=1)
        worker_proof = self.proof_for(pkt, key=worker_key)
        with self.assertRaises(AuthorizationError):
            self.commit(pkt, actor_id="coordinator-1", proof=worker_proof)
        self.assertEqual(self.ledger.count(), 0)

    def test_valid_append_and_hash_chain_verify(self):
        entry = self.commit(packet())
        self.assertEqual(entry.sequence, 1)
        self.assertEqual(entry.entry_version, 2)
        self.assertIsNotNone(entry.coordinator_proof)
        self.assertTrue(self.ledger.verify())
        self.assertTrue(self.ledger.verify_coordinator_authentication())
        self.assertEqual(self.ledger.count(), 1)

    def test_idempotent_redelivery_returns_original_entry(self):
        original = packet()
        first = self.commit(original)
        second = self.commit(original)
        self.assertEqual(first, second)
        self.assertEqual(self.ledger.count(), 1)

    def test_same_idempotency_key_with_different_packet_is_rejected(self):
        self.commit(packet())
        changed = packet(message_id="m-2", idempotency_key="idem:m-1")
        with self.assertRaises(DuplicatePacketError):
            self.commit(changed)

    def test_duplicate_message_id_with_different_content_is_rejected(self):
        self.commit(packet())
        changed = packet(payload={"value": 2})
        with self.assertRaises(DuplicatePacketError):
            self.commit(changed)

    def test_causal_parent_must_already_be_committed(self):
        child = packet(message_id="child", parents=("missing-parent",))
        with self.assertRaises(CausalDependencyError):
            self.commit(child)
        self.assertEqual(self.ledger.count(), 0)

    def test_committed_parent_allows_child(self):
        parent = packet(message_id="parent")
        self.commit(parent)
        child = packet(message_id="child", counter=2, parents=("parent",))
        self.commit(child)
        self.assertEqual(self.ledger.count(), 2)
        self.assertTrue(self.ledger.verify())

    def test_injected_failure_rolls_back_entire_append(self):
        def fail_after_insert(_entry):
            raise RuntimeError("injected crash before commit")

        with self.assertRaises(RuntimeError):
            self.commit(packet(), failpoint=fail_after_insert)
        self.assertEqual(self.ledger.count(), 0)
        self.assertTrue(self.ledger.verify())

    def test_restart_recovers_committed_entries(self):
        self.commit(packet())
        self.ledger.close()
        self.ledger = Ledger(self.path, coordinator_id="coordinator-1", keyring=self.keyring)
        self.assertEqual(self.ledger.count(), 1)
        self.assertTrue(self.ledger.verify())
        self.assertTrue(self.ledger.verify_coordinator_authentication())

    def test_hash_chain_detects_database_tampering(self):
        self.commit(packet())
        self.ledger._connection.execute(
            "UPDATE ledger_entries SET packet_json = ? WHERE sequence = 1",
            (json.dumps({"tampered": True}),),
        )
        self.assertFalse(self.ledger.verify())

    def test_entries_are_returned_in_sequence_order(self):
        for index in range(1, 4):
            self.commit(packet(message_id=f"m-{index}", counter=index))
        self.assertEqual([entry.sequence for entry in self.ledger.entries()], [1, 2, 3])

    def test_invalid_hmac_is_rejected(self):
        pkt = packet()
        proof = self.proof_for(pkt)
        forged = replace(proof, mac_sha256="0" * 64)
        with self.assertRaises(AuthorizationError):
            self.commit(pkt, proof=forged)
        self.assertEqual(self.ledger.count(), 0)

    def test_proof_is_bound_to_message_and_idempotency_key(self):
        first = packet(message_id="signed-message")
        other = packet(message_id="other-message")
        proof = self.proof_for(first)
        with self.assertRaises(AuthorizationError):
            self.commit(other, proof=proof)
        self.assertEqual(self.ledger.count(), 0)

    def test_expired_proof_is_rejected(self):
        pkt = packet()
        proof = self.proof_for(pkt, issued_at=self.now - 100, expires_at=self.now - 60)
        with self.assertRaises(AuthorizationError):
            self.commit(pkt, proof=proof)
        self.assertEqual(self.ledger.count(), 0)

    def test_future_issued_proof_is_rejected(self):
        pkt = packet()
        proof = self.proof_for(pkt, issued_at=self.now + 60, expires_at=self.now + 120)
        with self.assertRaises(AuthorizationError):
            self.commit(pkt, proof=proof)
        self.assertEqual(self.ledger.count(), 0)

    def test_nonce_replay_for_distinct_message_is_rejected(self):
        first = packet(message_id="first", producer="worker-a", counter=1)
        second = packet(message_id="second", producer="worker-b", counter=1)
        proof1 = self.proof_for(first, nonce="single-use-nonce")
        proof2 = self.proof_for(second, nonce="single-use-nonce")
        self.commit(first, proof=proof1)
        with self.assertRaises(AuthorizationError):
            self.commit(second, proof=proof2)
        self.assertEqual(self.ledger.count(), 1)

    def test_revoked_key_rejects_new_commits_but_old_proofs_remain_verifiable(self):
        self.commit(packet())
        self.keyring.revoke_key(self.key.key_id, revoked_at=self.now + 1)
        later = packet(message_id="later", producer="worker-b", counter=1)
        later_proof = issue_coordinator_proof(
            self.key, message_id=later.message_id, idempotency_key=later.idempotency_key,
            packet_sha256=hashlib.sha256(later.canonical_bytes()).hexdigest(),
            issued_at=self.now + 2, expires_at=self.now + 100, nonce="after-revocation",
        )
        with self.assertRaises(AuthorizationError):
            self.commit(later, proof=later_proof, now=self.now + 2)
        self.assertTrue(self.ledger.verify())
        self.assertEqual(self.ledger.count(), 1)

    def test_key_rotation_accepts_new_key_and_preserves_old_entry_verification(self):
        self.commit(packet())
        next_key = CoordinatorKey(
            key_id="coordinator-key-v2", coordinator_id="coordinator-1",
            secret=b"rotated-test-key-material-32-bytes-minimum!!",
        )
        self.keyring.add_key(next_key)
        next_packet = packet(message_id="after-rotation", producer="worker-b", counter=1)
        next_proof = self.proof_for(next_packet, key=next_key)
        self.commit(next_packet, proof=next_proof)
        self.assertTrue(self.ledger.verify())
        self.assertTrue(self.ledger.verify_coordinator_authentication())

    def test_legacy_v1_entry_is_integrity_valid_but_not_authenticated(self):
        pkt = packet()
        packet_json = pkt.canonical_bytes().decode("utf-8")
        digest = Ledger._entry_hash("0" * 64, pkt.canonical_bytes(), entry_version=1)
        self.ledger._connection.execute(
            """
            INSERT INTO ledger_entries
            (message_id, idempotency_key, producer_id, logical_counter,
             packet_json, previous_hash, entry_hash, entry_version, coordinator_proof_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1, NULL)
            """,
            (pkt.message_id, pkt.idempotency_key, pkt.producer_id, pkt.clock.counter,
             packet_json, "0" * 64, digest),
        )
        self.assertTrue(self.ledger.verify())
        self.assertFalse(self.ledger.verify_coordinator_authentication())


    def test_proof_is_bound_to_exact_packet_payload(self):
        original = packet(message_id="same-id", idempotency_key="same-idem", payload={"value": 1})
        altered = packet(message_id="same-id", idempotency_key="same-idem", payload={"value": 2})
        proof = self.proof_for(original)
        with self.assertRaises(AuthorizationError):
            self.commit(altered, proof=proof)
        self.assertEqual(self.ledger.count(), 0)

    def test_nonce_index_tampering_is_detected_and_blocks_future_commits(self):
        self.commit(packet())
        self.ledger._connection.execute("DELETE FROM coordinator_nonces")
        self.assertFalse(self.ledger.verify())
        with self.assertRaises(IntegrityError):
            self.commit(packet(message_id="next", producer="worker-b", counter=1))
        self.assertEqual(self.ledger.count(), 1)

    def test_coordinator_secret_never_appears_in_serialized_proof(self):
        pkt = packet()
        proof = self.proof_for(pkt)
        serialized = json.dumps(proof.to_dict())
        self.assertNotIn(self.key.secret.decode("utf-8"), serialized)
        self.assertEqual(set(proof.to_dict()), {
            "domain", "coordinator_id", "key_id", "message_id",
            "idempotency_key", "packet_sha256", "issued_at", "expires_at", "nonce", "mac_sha256",
        })


if __name__ == "__main__":
    unittest.main()
