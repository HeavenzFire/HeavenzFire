import json
import tempfile
import threading
import unittest
from pathlib import Path

from independence.protocol import (
    AuthorizationError,
    CausalDependencyError,
    DuplicatePacketError,
    IntegrityError,
    Ledger,
    LedgerError,
    LogicalClock,
    LogicalTimestamp,
    Packet,
    SideEffectClass,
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
        self.ledger = Ledger(self.path, coordinator_id="coordinator-1")

    def tearDown(self):
        self.ledger.close()
        self.temp.cleanup()

    def test_only_coordinator_can_commit(self):
        with self.assertRaises(AuthorizationError):
            self.ledger.append(packet(), actor_id="worker-a")
        self.assertEqual(self.ledger.count(), 0)

    def test_valid_append_and_hash_chain_verify(self):
        entry = self.ledger.append(packet(), actor_id="coordinator-1")
        self.assertEqual(entry.sequence, 1)
        self.assertTrue(self.ledger.verify())
        self.assertEqual(self.ledger.count(), 1)

    def test_idempotent_redelivery_returns_original_entry(self):
        original = packet()
        first = self.ledger.append(original, actor_id="coordinator-1")
        second = self.ledger.append(original, actor_id="coordinator-1")
        self.assertEqual(first, second)
        self.assertEqual(self.ledger.count(), 1)

    def test_same_idempotency_key_with_different_packet_is_rejected(self):
        self.ledger.append(packet(), actor_id="coordinator-1")
        changed = packet(message_id="m-2", idempotency_key="idem:m-1")
        with self.assertRaises(DuplicatePacketError):
            self.ledger.append(changed, actor_id="coordinator-1")

    def test_duplicate_message_id_with_different_content_is_rejected(self):
        self.ledger.append(packet(), actor_id="coordinator-1")
        changed = packet(payload={"value": 2})
        with self.assertRaises(DuplicatePacketError):
            self.ledger.append(changed, actor_id="coordinator-1")

    def test_causal_parent_must_already_be_committed(self):
        child = packet(message_id="child", parents=("missing-parent",))
        with self.assertRaises(CausalDependencyError):
            self.ledger.append(child, actor_id="coordinator-1")
        self.assertEqual(self.ledger.count(), 0)

    def test_committed_parent_allows_child(self):
        parent = packet(message_id="parent")
        self.ledger.append(parent, actor_id="coordinator-1")
        child = packet(message_id="child", counter=2, parents=("parent",))
        self.ledger.append(child, actor_id="coordinator-1")
        self.assertEqual(self.ledger.count(), 2)
        self.assertTrue(self.ledger.verify())

    def test_injected_failure_rolls_back_entire_append(self):
        def fail_after_insert(_entry):
            raise RuntimeError("injected crash before commit")

        with self.assertRaises(RuntimeError):
            self.ledger.append(packet(), actor_id="coordinator-1",
                               failpoint=fail_after_insert)
        self.assertEqual(self.ledger.count(), 0)
        self.assertTrue(self.ledger.verify())

    def test_restart_recovers_committed_entries(self):
        self.ledger.append(packet(), actor_id="coordinator-1")
        self.ledger.close()
        self.ledger = Ledger(self.path, coordinator_id="coordinator-1")
        self.assertEqual(self.ledger.count(), 1)
        self.assertTrue(self.ledger.verify())

    def test_hash_chain_detects_database_tampering(self):
        self.ledger.append(packet(), actor_id="coordinator-1")
        self.ledger._connection.execute(
            "UPDATE ledger_entries SET packet_json = ? WHERE sequence = 1",
            (json.dumps({"tampered": True}),),
        )
        self.assertFalse(self.ledger.verify())

    def test_entries_are_returned_in_sequence_order(self):
        for index in range(1, 4):
            self.ledger.append(
                packet(message_id=f"m-{index}", counter=index),
                actor_id="coordinator-1",
            )
        self.assertEqual(
            [entry.sequence for entry in self.ledger.entries()],
            [1, 2, 3],
        )


if __name__ == "__main__":
    unittest.main()
