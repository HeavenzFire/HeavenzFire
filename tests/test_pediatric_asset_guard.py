"""Synthetic-only tests for pediatric asset-protection primitives."""
import hashlib
import hmac
import tempfile
import threading
import unittest
from dataclasses import replace
from pathlib import Path

from security.pediatric_fap.asset_guard import (
    CoordinatorError, CoordinatorStore, Decision, SignedAuthorization,
    PAYMENT_EXECUTION_ENABLED, authorization_payload, compose_decisions,
)

FIXTURE_KEYS = {
    "principal-1": b"test-only-key-principal-1",
    "principal-a": b"test-only-key-principal-a",
    "principal-b": b"test-only-key-principal-b",
    "same-principal": b"test-only-key-same-principal",
}
NOW = 1_800_000_000.0


def signed_record(nonce="nonce-1", decision=1, principal_id="principal-1", action="pediatric.review"):
    record = SignedAuthorization(
        decision=decision, subject_id="synthetic-subject",
        action=action, resource_digest="a" * 64,
        policy_digest="b" * 64, issuer_id="fixture-issuer",
        principal_id=principal_id, key_id="fixture-key", nonce=nonce, issued_at=NOW - 10,
        expires_at=NOW + 300, signature_hex="00",
    )
    signature = hmac.new(
        FIXTURE_KEYS[principal_id], authorization_payload(record), hashlib.sha256
    ).hexdigest()
    return replace(record, signature_hex=signature)


def fixture_verifier(principal_id, key_id, payload, signature):
    if key_id != "fixture-key" or principal_id not in FIXTURE_KEYS:
        return False
    expected = hmac.new(FIXTURE_KEYS[principal_id], payload, hashlib.sha256).digest()
    return hmac.compare_digest(expected, signature)


EXPECTED_SCOPE = {
    "subject_id": "synthetic-subject",
    "action": "pediatric.review",
    "resource_digest": "a" * 64,
    "policy_digest": "b" * 64,
}
DUAL_SCOPE = dict(EXPECTED_SCOPE, action="pediatric.award.authorization")


class TernaryAuthorizationTests(unittest.TestCase):
    def test_conservative_minimum_composition(self):
        self.assertEqual(compose_decisions(1, 1), Decision.ALLOW)
        self.assertEqual(compose_decisions(1, 0, 1), Decision.ABSTAIN)
        self.assertEqual(compose_decisions(0, -1, 1), Decision.DENY)
        self.assertEqual(compose_decisions(), Decision.ABSTAIN)

    def test_boolean_and_out_of_range_decisions_rejected(self):
        for value in (True, False, 2, -2, 1.0, "1"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                compose_decisions(value)

    def test_missing_verifier_abstains(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            self.assertEqual(
                store.authorize(signed_record(), None, EXPECTED_SCOPE, NOW),
                Decision.ABSTAIN,
            )

    def test_valid_signed_authorization_is_consumed(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            self.assertEqual(
                store.authorize(signed_record(), fixture_verifier,
                                EXPECTED_SCOPE, NOW),
                Decision.ALLOW,
            )
            self.assertTrue(store.verify_ledger()["valid"])
            self.assertEqual(store.verify_ledger()["count"], 1)

    def test_nonce_replay_rejected_after_store_restart(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "state.sqlite"
            first = CoordinatorStore(path)
            record = signed_record()
            self.assertEqual(first.authorize(record, fixture_verifier,
                                             EXPECTED_SCOPE, NOW), Decision.ALLOW)
            reopened = CoordinatorStore(path)
            self.assertEqual(reopened.authorize(record, fixture_verifier,
                                                EXPECTED_SCOPE, NOW), Decision.DENY)
            self.assertEqual(reopened.verify_ledger()["count"], 1)

    def test_scope_substitution_denied_without_consuming_nonce(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            wrong = dict(EXPECTED_SCOPE, resource_digest="c" * 64)
            record = signed_record()
            self.assertEqual(store.authorize(record, fixture_verifier, wrong, NOW),
                             Decision.DENY)
            self.assertEqual(store.authorize(record, fixture_verifier,
                                             EXPECTED_SCOPE, NOW), Decision.ALLOW)

    def test_signature_is_bound_to_the_declared_principal(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            signed_by_a = signed_record(principal_id="principal-a")
            relabeled_as_b = replace(signed_by_a, principal_id="principal-b")
            self.assertEqual(
                store.authorize(relabeled_as_b, fixture_verifier, EXPECTED_SCOPE, NOW),
                Decision.DENY,
            )

    def test_forged_signature_denied(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            forged = replace(signed_record(), signature_hex="ff" * 32)
            self.assertEqual(store.authorize(forged, fixture_verifier,
                                             EXPECTED_SCOPE, NOW), Decision.DENY)

    def test_expired_authorization_abstains(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            record = signed_record()
            self.assertEqual(store.authorize(record, fixture_verifier,
                                             EXPECTED_SCOPE, NOW + 301),
                             Decision.ABSTAIN)

    def test_concurrent_replay_consumes_nonce_exactly_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "state.sqlite"
            stores = [CoordinatorStore(path), CoordinatorStore(path)]
            record = signed_record()
            barrier = threading.Barrier(2)
            results = []

            def authorize(store):
                barrier.wait()
                results.append(store.authorize(record, fixture_verifier,
                                                EXPECTED_SCOPE, NOW))

            threads = [threading.Thread(target=authorize, args=(store,))
                       for store in stores]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join(timeout=10)
            self.assertEqual(sorted(int(value) for value in results), [-1, 1])
            self.assertEqual(stores[0].verify_ledger()["count"], 1)

    def test_payment_execution_and_allocation_are_not_implemented(self):
        self.assertIs(PAYMENT_EXECUTION_ENABLED, False)
        self.assertFalse(hasattr(CoordinatorStore, "allocate"))


    def test_single_principal_cannot_authorize_allocation(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            action = "fund.allocation.authorization"
            record = signed_record(action=action)
            scope = dict(EXPECTED_SCOPE, action=action)
            self.assertEqual(store.authorize(record, fixture_verifier,
                                             scope, NOW), Decision.ABSTAIN)

    def test_dual_authorization_requires_two_distinct_signed_principals(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            approvals = [
                signed_record("nonce-a", 1, "principal-a", "pediatric.award.authorization"),
                signed_record("nonce-b", 1, "principal-b", "pediatric.award.authorization"),
            ]
            self.assertEqual(store.authorize_dual(approvals, fixture_verifier,
                                                  DUAL_SCOPE, NOW), Decision.ALLOW)

    def test_dual_authorization_rejects_same_principal(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            approvals = [
                signed_record("nonce-a", 1, "same-principal", "pediatric.award.authorization"),
                signed_record("nonce-b", 1, "same-principal", "pediatric.award.authorization"),
            ]
            self.assertEqual(store.authorize_dual(approvals, fixture_verifier,
                                                  DUAL_SCOPE, NOW), Decision.DENY)

    def test_dual_authorization_abstains_when_one_approval_is_missing(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            self.assertEqual(store.authorize_dual([signed_record(action="pediatric.award.authorization")], fixture_verifier,
                                                  DUAL_SCOPE, NOW), Decision.ABSTAIN)

    def test_dual_authorization_replay_is_rejected_atomically(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            approvals = [
                signed_record("nonce-a", 1, "principal-a", "pediatric.award.authorization"),
                signed_record("nonce-b", 1, "principal-b", "pediatric.award.authorization"),
            ]
            self.assertEqual(store.authorize_dual(approvals, fixture_verifier,
                                                  DUAL_SCOPE, NOW), Decision.ALLOW)
            self.assertEqual(store.authorize_dual(approvals, fixture_verifier,
                                                  DUAL_SCOPE, NOW), Decision.DENY)

    def test_malformed_clock_and_truthy_non_boolean_verifier_fail_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            malformed = replace(signed_record(), issued_at="not-a-clock")
            self.assertEqual(store.authorize(malformed, fixture_verifier,
                                             EXPECTED_SCOPE, NOW), Decision.ABSTAIN)
            self.assertEqual(store.authorize(signed_record(), lambda *_: 1,
                                             EXPECTED_SCOPE, NOW), Decision.DENY)


class AtomicCoordinatorTests(unittest.TestCase):
    def test_idempotent_submission_and_payload_conflict(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            task, created = store.submit_task("idem-1", "synthetic payload", "task-1")
            again, created_again = store.submit_task(
                "idem-1", "synthetic payload", "ignored-task-id"
            )
            self.assertEqual((task, created), ("task-1", True))
            self.assertEqual((again, created_again), ("task-1", False))
            with self.assertRaises(CoordinatorError):
                store.submit_task("idem-1", "different payload")

    def test_concurrent_claim_has_exactly_one_owner(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "state.sqlite"
            store = CoordinatorStore(path)
            store.submit_task("idem", "synthetic", "task")
            barrier = threading.Barrier(2)
            results = []
            errors = []

            def claim(worker):
                try:
                    local = CoordinatorStore(path)
                    barrier.wait()
                    results.append(local.claim_task("task", worker, NOW, 60))
                except Exception as exc:
                    errors.append(exc)

            threads = [threading.Thread(target=claim, args=(f"worker-{i}",))
                       for i in range(2)]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join(timeout=10)
            self.assertFalse(errors)
            self.assertTrue(all(not thread.is_alive() for thread in threads))
            self.assertEqual(sum(result is not None for result in results), 1)

    def test_expired_lease_reassignment_rejects_stale_worker(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            store.submit_task("idem", "synthetic", "task")
            first = store.claim_task("task", "worker-a", NOW, 5)
            self.assertIsNotNone(first)
            self.assertIsNone(store.claim_task("task", "worker-b", NOW + 1, 5))
            second = store.claim_task("task", "worker-b", NOW + 6, 5)
            self.assertIsNotNone(second)
            self.assertFalse(store.complete_task(first, "result-a", NOW + 7))
            self.assertTrue(store.complete_task(second, "result-b", NOW + 7))

    def test_completion_is_idempotent_only_for_same_result(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            store.submit_task("idem", "synthetic", "task")
            lease = store.claim_task("task", "worker", NOW, 30)
            self.assertTrue(store.complete_task(lease, "result", NOW + 1))
            self.assertTrue(store.complete_task(lease, "result", NOW + 2))
            self.assertFalse(store.complete_task(lease, "different", NOW + 2))

    def test_ledger_is_append_only_and_hash_chain_verifies(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "state.sqlite"
            store = CoordinatorStore(path)
            store.submit_task("idem", "synthetic", "task")
            self.assertTrue(store.verify_ledger()["valid"])
            import sqlite3
            db = sqlite3.connect(path)
            try:
                with self.assertRaises(sqlite3.IntegrityError):
                    db.execute("UPDATE ledger SET event_json='{}' WHERE sequence=1")
            finally:
                db.close()
            self.assertTrue(store.verify_ledger()["valid"])

    def test_hash_chain_detects_database_tampering(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "state.sqlite"
            store = CoordinatorStore(path)
            store.submit_task("idem", "synthetic", "task")
            import sqlite3
            db = sqlite3.connect(path)
            try:
                db.execute("DROP TRIGGER ledger_no_update")
                db.execute("UPDATE ledger SET event_json='{}' WHERE sequence=1")
                db.commit()
            finally:
                db.close()
            self.assertFalse(store.verify_ledger()["valid"])


if __name__ == "__main__":
    unittest.main()


class AtomicAuthorizedClaimTests(unittest.TestCase):
    def _approvals(self, action="pediatric.award.authorization", decisions=(1, 1)):
        scope = dict(EXPECTED_SCOPE, action=action)
        approvals = [
            signed_record("claim-nonce-a", decisions[0], "principal-a", action),
            signed_record("claim-nonce-b", decisions[1], "principal-b", action),
        ]
        return approvals, scope

    def test_dual_allow_and_claim_are_one_atomic_operation(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            store.submit_task("claim-idem", "synthetic task", "task-claim", authorization_required=True)
            approvals, scope = self._approvals()
            decision, lease = store.authorize_and_claim(
                approvals, fixture_verifier, scope, "task-claim", "worker-a", NOW, 60
            )
            self.assertEqual(decision, Decision.ALLOW)
            self.assertIsNotNone(lease)
            self.assertEqual(lease.worker_id, "worker-a")
            ledger = store.verify_ledger()
            self.assertTrue(ledger["valid"])
            self.assertEqual(ledger["count"], 3)

    def test_abstain_or_deny_never_claims_task(self):
        for decisions, expected in (((1, 0), Decision.ABSTAIN),
                                    ((1, -1), Decision.DENY)):
            with self.subTest(decisions=decisions), tempfile.TemporaryDirectory() as tmp:
                store = CoordinatorStore(Path(tmp) / "state.sqlite")
                store.submit_task("idem", "synthetic", "task", authorization_required=True)
                approvals, scope = self._approvals(decisions=decisions)
                decision, lease = store.authorize_and_claim(
                    approvals, fixture_verifier, scope, "task", "worker", NOW
                )
                self.assertEqual(decision, expected)
                self.assertIsNone(lease)
                self.assertIsNone(store.claim_task("task", "other-worker", NOW))

    def test_replay_cannot_obtain_second_lease(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            store.submit_task("idem", "synthetic", "task", authorization_required=True)
            approvals, scope = self._approvals()
            first, lease = store.authorize_and_claim(
                approvals, fixture_verifier, scope, "task", "worker-a", NOW
            )
            second, no_lease = store.authorize_and_claim(
                approvals, fixture_verifier, scope, "task", "worker-b", NOW + 61
            )
            self.assertEqual(first, Decision.ALLOW)
            self.assertIsNotNone(lease)
            self.assertEqual(second, Decision.DENY)
            self.assertIsNone(no_lease)

    def test_missing_verifier_fails_closed_without_claim(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            store.submit_task("idem", "synthetic", "task", authorization_required=True)
            approvals, scope = self._approvals()
            decision, lease = store.authorize_and_claim(
                approvals, None, scope, "task", "worker", NOW
            )
            self.assertEqual(decision, Decision.ABSTAIN)
            self.assertIsNone(lease)

    def test_payment_execution_authorization_cannot_claim(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            store.submit_task("idem", "synthetic", "task", authorization_required=True)
            approvals, scope = self._approvals("payment.execution.authorization")
            decision, lease = store.authorize_and_claim(
                approvals, fixture_verifier, scope, "task", "worker", NOW
            )
            self.assertEqual(decision, Decision.ABSTAIN)
            self.assertIsNone(lease)

    def test_missing_task_does_not_consume_approval_nonces(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CoordinatorStore(Path(tmp) / "state.sqlite")
            approvals, scope = self._approvals()
            decision, lease = store.authorize_and_claim(
                approvals, fixture_verifier, scope, "absent", "worker", NOW
            )
            self.assertEqual(decision, Decision.DENY)
            self.assertIsNone(lease)
            store.submit_task("idem", "synthetic", "task", authorization_required=True)
            decision, lease = store.authorize_and_claim(
                approvals, fixture_verifier, scope, "task", "worker", NOW
            )
            self.assertEqual(decision, Decision.ALLOW)
            self.assertIsNotNone(lease)

    def test_concurrent_duplicate_approvals_produce_one_lease(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "state.sqlite"
            store = CoordinatorStore(path)
            store.submit_task("idem", "synthetic", "task", authorization_required=True)
            approvals, scope = self._approvals()
            barrier = threading.Barrier(2)
            results = []
            def claim(worker):
                local = CoordinatorStore(path)
                barrier.wait()
                results.append(local.authorize_and_claim(
                    approvals, fixture_verifier, scope, "task", worker, NOW
                ))
            threads = [threading.Thread(target=claim, args=(f"worker-{i}",))
                       for i in range(2)]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join(timeout=10)
            self.assertTrue(all(not thread.is_alive() for thread in threads))
            self.assertEqual(sum(lease is not None for _, lease in results), 1)
            self.assertEqual(store.verify_ledger()["count"], 3)
