import sys
from pathlib import Path
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src"))

from azazel.contracts import (
    ENGINE_CONTRACTS, CAPABILITY_STATUSES, AzazelStateStore,
    ContractError, VersionConflict, PermissionDenied, initial_state,
    validate_state, verify_event_chain,
)


class StateContractTests(unittest.TestCase):
    def test_initial_state_has_all_eight_engine_partitions(self):
        state = initial_state("test-state")
        validate_state(state)
        self.assertEqual(set(ENGINE_CONTRACTS), set(state["capabilities"]))
        self.assertEqual(8, len(ENGINE_CONTRACTS))
        for engine, contract in ENGINE_CONTRACTS.items():
            self.assertIn(contract["partition"], state)
            self.assertIn(state[contract["partition"]]["status"], CAPABILITY_STATUSES)
            self.assertTrue(contract["operations"])

    def test_rejects_missing_partition_and_unknown_status(self):
        state = initial_state()
        del state["body"]
        with self.assertRaises(ContractError):
            validate_state(state)
        state = initial_state()
        state["capabilities"]["body"]["status"] = "MAGICALLY_DONE"
        with self.assertRaises(ContractError):
            validate_state(state)

    def test_compare_and_swap_prevents_lost_update(self):
        store = AzazelStateStore()
        store.commit(expected_version=0, actor="test", event_type="azazel.affect.state.updated.v1",
                     partition="affective", patch={"valence": 0.2}, idempotency_key="a")
        with self.assertRaises(VersionConflict):
            store.commit(expected_version=0, actor="test", event_type="azazel.affect.state.updated.v1",
                         partition="affective", patch={"valence": 0.4}, idempotency_key="b")

    def test_idempotent_retry_does_not_duplicate_event(self):
        store = AzazelStateStore()
        first = store.commit(expected_version=0, actor="test", event_type="azazel.body.pose.changed.v1",
                             partition="body", patch={"pose": {"root": [0, 0, 0]}}, idempotency_key="same")
        second = store.commit(expected_version=0, actor="test", event_type="azazel.body.pose.changed.v1",
                              partition="body", patch={"pose": {"root": [0, 0, 0]}}, idempotency_key="same")
        self.assertFalse(first.replayed)
        self.assertTrue(second.replayed)
        self.assertEqual(1, len(store.events()))
        self.assertEqual(first.event["eventId"], second.event["eventId"])

    def test_hash_chain_verifies_and_detects_tampering(self):
        store = AzazelStateStore()
        store.commit(expected_version=0, actor="test", event_type="azazel.affect.state.updated.v1",
                     partition="affective", patch={"arousal": 0.3}, idempotency_key="one")
        store.commit(expected_version=1, actor="test", event_type="azazel.motor.plan.created.v1",
                     partition="motor", patch={"pose": {"head": "neutral"}}, idempotency_key="two")
        events = store.events()
        self.assertTrue(verify_event_chain(events))
        events[0]["payload"]["partition"] = "research"
        self.assertFalse(verify_event_chain(events))

    def test_unknown_partition_and_invalid_patch_rejected(self):
        store = AzazelStateStore()
        with self.assertRaises(ContractError):
            store.commit(expected_version=0, actor="test", event_type="x", partition="shadow", patch={}, idempotency_key="x")
        with self.assertRaises(ContractError):
            store.commit(expected_version=0, actor="test", event_type="x", partition="body", patch=[], idempotency_key="y")

    def test_sensor_permissions_default_off_and_require_explicit_grant(self):
        store = AzazelStateStore()
        self.assertFalse(store.authorize_sensor_use(modality="camera", grant_id="g1", purpose="room mapping"))
        with self.assertRaises(PermissionDenied):
            store.commit(expected_version=0, actor="test", event_type="sensor", partition="sensory",
                         patch={"camera": True}, idempotency_key="bypass")
        expiry = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
        store.grant_sensor(modality="camera", actor="human", purpose="room mapping", expires_at=expiry, grant_id="g1")
        self.assertTrue(store.authorize_sensor_use(modality="camera", grant_id="g1", purpose="room mapping"))
        self.assertFalse(store.authorize_sensor_use(modality="camera", grant_id="g1", purpose="other purpose"))

    def test_sensor_revocation_is_immediate_and_audited(self):
        store = AzazelStateStore()
        expiry = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
        store.grant_sensor(modality="microphone", actor="human", purpose="speech input", expires_at=expiry, grant_id="m1")
        self.assertTrue(store.authorize_sensor_use(modality="microphone", grant_id="m1", purpose="speech input"))
        store.revoke_sensor(modality="microphone", grant_id="m1", actor="human")
        self.assertFalse(store.authorize_sensor_use(modality="microphone", grant_id="m1", purpose="speech input"))
        self.assertEqual("azazel.sensor.permission.revoked.v1", store.events()[-1]["eventType"])

    def test_naive_expiry_is_rejected(self):
        store = AzazelStateStore()
        store.grant_sensor(modality="camera", actor="human", purpose="test", expires_at="2099-01-01T00:00:00", grant_id="naive")
        with self.assertRaises(ContractError):
            store.authorize_sensor_use(modality="camera", grant_id="naive", purpose="test")

    def test_external_actuation_is_disabled(self):
        store = AzazelStateStore()
        with self.assertRaises(PermissionDenied):
            store.commit(expected_version=0, actor="test", event_type="motor", partition="safety",
                         patch={"externalActuation": True}, idempotency_key="actuate")

    def test_raw_sensor_payload_is_not_accepted_by_generic_commit(self):
        store = AzazelStateStore()
        with self.assertRaises(ContractError):
            store.commit(expected_version=0, actor="test", event_type="frame", partition="sensory",
                         patch={"rawFrame": "base64"}, idempotency_key="frame")

    def test_every_engine_contract_is_unique_and_has_operations(self):
        partitions = [v["partition"] for v in ENGINE_CONTRACTS.values()]
        self.assertEqual(8, len(set(partitions)))
        for spec in ENGINE_CONTRACTS.values():
            self.assertGreaterEqual(len(spec["operations"]), 4)


if __name__ == "__main__":
    unittest.main(verbosity=2)
