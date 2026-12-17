import asyncio
import hashlib
import json
import random
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

from security.complete_system_proof import Decision, Evidence, Gate
from security.complete_system_proof.verifier import verify_ledger, verify_payload_digest

NOW = 1_800_000_000.0

def digest(payload):
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":"),
        ensure_ascii=False, allow_nan=False).encode("utf-8")).hexdigest()

class TestAttestor:
    def __call__(self, evidence):
        return evidence.attestation_ref == "test-attestation-v1"

class CompleteSystemProofTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "decisions.jsonl"
        self.gate = Gate(self.path, TestAttestor(), clock=lambda: NOW)

    def evidence(self, **changes):
        payload = {"subject": "worker-a", "action": "read", "object": "doc-1"}
        values = dict(schema_version="1.0", subject="worker-a", action="read",
            payload=payload, payload_sha256=digest(payload), nonce="nonce-1",
            sequence=1, issued_at=NOW - 1, expires_at=NOW + 30,
            attestation_ref="test-attestation-v1")
        values.update(changes)
        return Evidence(**values)

    def test_valid_independently_attested_proof_allows_and_records(self):
        result = self.gate.evaluate(self.evidence(), "worker-a", "read")
        self.assertIs(result.decision, Decision.ALLOW)
        self.assertTrue(verify_ledger(self.path)["valid"])
        self.assertEqual(verify_ledger(self.path)["records"], 1)

    def test_no_attestor_never_allows(self):
        result = Gate(self.path, None, clock=lambda: NOW).evaluate(
            self.evidence(), "worker-a", "read")
        self.assertIs(result.decision, Decision.ABSTAIN)

    def test_attestor_exception_abstains(self):
        def broken(_): raise RuntimeError("offline")
        result = Gate(self.path, broken, clock=lambda: NOW).evaluate(
            self.evidence(), "worker-a", "read")
        self.assertIs(result.decision, Decision.ABSTAIN)

    def test_false_attestor_abstains(self):
        result = Gate(self.path, lambda _: False, clock=lambda: NOW).evaluate(
            self.evidence(), "worker-a", "read")
        self.assertIs(result.decision, Decision.ABSTAIN)

    def test_non_boolean_truthy_attestor_abstains(self):
        result = Gate(self.path, lambda _: "yes", clock=lambda: NOW).evaluate(
            self.evidence(), "worker-a", "read")
        self.assertIs(result.decision, Decision.ABSTAIN)

    def test_malformed_input_abstains(self):
        self.assertIs(self.gate.evaluate({"decision": 1}, "worker-a", "read").decision,
                      Decision.ABSTAIN)

    def test_schema_mismatch_abstains(self):
        self.assertIs(self.gate.evaluate(self.evidence(schema_version="9"),
            "worker-a", "read").decision, Decision.ABSTAIN)

    def test_stale_and_future_evidence_abstain(self):
        stale = self.evidence(issued_at=NOW - 1000, expires_at=NOW + 1)
        future = self.evidence(issued_at=NOW + 1, expires_at=NOW + 30)
        self.assertIs(self.gate.evaluate(stale, "worker-a", "read").decision,
                      Decision.ABSTAIN)
        other = Gate(Path(self.tmp.name) / "future.jsonl", TestAttestor(),
                     clock=lambda: NOW)
        self.assertIs(other.evaluate(future, "worker-a", "read").decision,
                      Decision.ABSTAIN)

    def test_nan_timestamp_abstains(self):
        self.assertIs(self.gate.evaluate(self.evidence(issued_at=float("nan")),
            "worker-a", "read").decision, Decision.ABSTAIN)

    def test_missing_attestation_abstains(self):
        self.assertIs(self.gate.evaluate(self.evidence(attestation_ref=""),
            "worker-a", "read").decision, Decision.ABSTAIN)

    def test_hash_tampering_denies(self):
        bad = self.evidence(payload={"subject": "attacker"})
        self.assertIs(self.gate.evaluate(bad, "worker-a", "read").decision,
                      Decision.DENY)

    def test_verified_violation_denies(self):
        self.assertIs(self.gate.evaluate(self.evidence(verified_violation=True),
            "worker-a", "read").decision, Decision.DENY)

    def test_malformed_truth_flags_abstain(self):
        self.assertIs(self.gate.evaluate(self.evidence(conflict=1),
            "worker-a", "read").decision, Decision.ABSTAIN)

    def test_conflict_abstains(self):
        self.assertIs(self.gate.evaluate(self.evidence(conflict=True),
            "worker-a", "read").decision, Decision.ABSTAIN)

    def test_subject_and_action_confused_deputy_attempt_abstains(self):
        self.assertIs(self.gate.evaluate(self.evidence(), "worker-b", "read").decision,
                      Decision.ABSTAIN)
        other = Gate(Path(self.tmp.name) / "action.jsonl", TestAttestor(),
                     clock=lambda: NOW)
        self.assertIs(other.evaluate(self.evidence(), "worker-a", "delete").decision,
                      Decision.ABSTAIN)

    def test_attestor_mutation_is_detected_before_allow(self):
        proof = self.evidence()
        def mutating_attestor(evidence):
            evidence.payload["object"] = "other-doc"
            return True
        result = Gate(self.path, mutating_attestor, clock=lambda: NOW).evaluate(
            proof, "worker-a", "read")
        self.assertIs(result.decision, Decision.DENY)

    def test_replay_denies(self):
        proof = self.evidence()
        self.assertIs(self.gate.evaluate(proof, "worker-a", "read").decision,
                      Decision.ALLOW)
        self.assertIs(self.gate.evaluate(proof, "worker-a", "read").decision,
                      Decision.DENY)

    def test_restart_does_not_reauthorize_replayed_proof(self):
        proof = self.evidence()
        self.assertIs(self.gate.evaluate(proof, "worker-a", "read").decision,
                      Decision.ALLOW)
        restarted = Gate(self.path, TestAttestor(), clock=lambda: NOW)
        self.assertIs(restarted.evaluate(proof, "worker-a", "read").decision,
                      Decision.DENY)

    def test_abstain_is_absorbing_for_same_nonce_across_retry(self):
        proof = self.evidence()
        first = Gate(self.path, lambda _: False, clock=lambda: NOW)
        self.assertIs(first.evaluate(proof, "worker-a", "read").decision,
                      Decision.ABSTAIN)
        restarted = Gate(self.path, TestAttestor(), clock=lambda: NOW)
        self.assertIs(restarted.evaluate(proof, "worker-a", "read").decision,
                      Decision.DENY)

    def test_sequence_gap_abstains(self):
        self.assertIs(self.gate.evaluate(self.evidence(sequence=2),
            "worker-a", "read").decision, Decision.ABSTAIN)

    def test_ledger_tampering_denies(self):
        self.gate.evaluate(self.evidence(), "worker-a", "read")
        raw = self.path.read_text(encoding="utf-8").replace('"decision":1', '"decision":0')
        self.path.write_text(raw, encoding="utf-8")
        result = self.gate.evaluate(self.evidence(nonce="nonce-2", sequence=2),
            "worker-a", "read")
        self.assertIs(result.decision, Decision.DENY)
        self.assertFalse(verify_ledger(self.path)["valid"])

    def test_ledger_write_failure_abstains(self):
        with patch("security.complete_system_proof.gate.os.fsync",
                   side_effect=OSError("simulated durability failure")):
            result = Gate(self.path, TestAttestor(), clock=lambda: NOW).evaluate(
                self.evidence(), "worker-a", "read")
        self.assertIs(result.decision, Decision.ABSTAIN)

    def test_property_no_allow_without_attestor_success(self):
        rng = random.Random(90210)
        for index in range(2500):
            attested = bool(rng.getrandbits(1))
            proof = self.evidence(nonce=f"p-{index}", sequence=index + 1,
                attestation_ref="test-attestation-v1" if attested else "untrusted")
            result = self.gate.evaluate(proof, "worker-a", "read")
            self.assertEqual(result.decision is Decision.ALLOW, attested)

    def test_property_evidence_removal_never_increases_authority(self):
        base = self.evidence()
        self.assertIs(self.gate.evaluate(base, "worker-a", "read").decision,
                      Decision.ALLOW)
        variants = (("attestation_ref", ""), ("nonce", ""), ("schema_version", ""),
                    ("expires_at", NOW - 1), ("issued_at", NOW + 1))
        for index, (field, value) in enumerate(variants):
            fresh = Gate(Path(self.tmp.name) / f"removed-{index}.jsonl",
                         TestAttestor(), clock=lambda: NOW)
            reduced = Evidence(**{**base.__dict__, "nonce": f"removed-{index}",
                                  "sequence": 1, field: value})
            self.assertIsNot(fresh.evaluate(reduced, "worker-a", "read").decision,
                             Decision.ALLOW)

    def test_concurrent_duplicate_nonce_allows_at_most_once(self):
        proof = self.evidence()
        results = []
        barrier = threading.Barrier(8)
        def attempt():
            barrier.wait()
            results.append(self.gate.evaluate(proof, "worker-a", "read").decision)
        threads = [threading.Thread(target=attempt) for _ in range(8)]
        for thread in threads: thread.start()
        for thread in threads: thread.join()
        self.assertEqual(results.count(Decision.ALLOW), 1)
        self.assertEqual(results.count(Decision.DENY), 7)

    def test_independent_payload_verifier_rejects_mutation(self):
        self.assertTrue(verify_payload_digest({"a": 1}, digest({"a": 1})))
        self.assertFalse(verify_payload_digest({"a": 2}, digest({"a": 1})))

    def test_async_boundary_uses_same_gate_and_replay_state(self):
        async def run():
            first = await asyncio.to_thread(self.gate.evaluate, self.evidence(),
                                             "worker-a", "read")
            second = await asyncio.to_thread(self.gate.evaluate, self.evidence(),
                                              "worker-a", "read")
            return first.decision, second.decision
        self.assertEqual(asyncio.run(run()), (Decision.ALLOW, Decision.DENY))


    def test_verified_policy_denial_is_not_mislabeled_as_tampering(self):
        with tempfile.TemporaryDirectory() as f:
            gate=Gate(Path(f)/"ledger.jsonl",TestAttestor(),clock=lambda:NOW)
            from dataclasses import replace
            denied=replace(self.evidence(),verified_policy_denial=True)
            self.assertEqual(gate.evaluate(denied,"worker-a","read").decision,Decision.DENY)

    def test_ledger_fsync_failure_abstains_and_rolls_back_allow_record(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as f:
            path = Path(f) / "ledger.jsonl"
            gate = Gate(path, TestAttestor(), clock=lambda: NOW)
            with patch("security.complete_system_proof.gate.os.fsync", side_effect=OSError("fsync failure")):
                result = gate.evaluate(self.evidence(), "worker-a", "read")
            self.assertEqual(result.decision, Decision.ABSTAIN)
            check = verify_ledger(path)
            self.assertTrue(check["valid"])
            self.assertEqual(check["records"], 0)

if __name__ == "__main__":
    unittest.main()
