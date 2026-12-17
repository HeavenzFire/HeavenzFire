import tempfile
import time
import unittest
from pathlib import Path

from security.complete_system_proof import Decision, Evidence, Gate
from tests.test_complete_system_proof import NOW, TestAttestor, digest


class TimeoutAndAbsorptionTests(unittest.TestCase):
    def evidence(self):
        payload = {"subject": "worker-a", "action": "read"}
        return Evidence(
            schema_version="1.0", subject="worker-a", action="read",
            payload=payload, payload_sha256=digest(payload), nonce="timeout-nonce",
            sequence=1, issued_at=NOW - 1, expires_at=NOW + 20,
            attestation_ref="test-attestation-v1",
        )

    def test_attestation_timeout_abstains_and_cannot_be_upgraded(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "ledger.jsonl"
            def slow(_):
                time.sleep(0.05)
                return True
            first = Gate(path, slow, clock=lambda: NOW,
                         attestation_timeout_seconds=0.001)
            self.assertIs(first.evaluate(self.evidence(), "worker-a", "read").decision,
                          Decision.ABSTAIN)
            restarted = Gate(path, TestAttestor(), clock=lambda: NOW)
            self.assertIs(restarted.evaluate(self.evidence(), "worker-a", "read").decision,
                          Decision.DENY)

    def test_deny_is_absorbing_for_same_nonce(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "ledger.jsonl"
            proof = self.evidence()
            denied = Evidence(**{**proof.__dict__, "verified_violation": True})
            first = Gate(path, TestAttestor(), clock=lambda: NOW)
            self.assertIs(first.evaluate(denied, "worker-a", "read").decision,
                          Decision.DENY)
            restarted = Gate(path, TestAttestor(), clock=lambda: NOW)
            self.assertIs(restarted.evaluate(proof, "worker-a", "read").decision,
                          Decision.DENY)


if __name__ == "__main__":
    unittest.main()
