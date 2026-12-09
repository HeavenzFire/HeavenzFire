import unittest

from autonomy import ActionRequest, CapabilityPolicy, Decision, ResourceBudget
from autonomy.integrity import IntegrityEvidence, evaluate_integrity


class IntegrityTests(unittest.TestCase):
    def setUp(self):
        self.policy = CapabilityPolicy(
            allowed_actions=frozenset({"unit_test"}),
            allowed_capabilities=frozenset({"isolated_workspace"}),
            budget=ResourceBudget(120, 1024, 0),
        )
        self.request = ActionRequest(
            task_id="integrity-1",
            action="unit_test",
            capability="isolated_workspace",
            cpu_seconds=30,
            memory_mb=256,
            idempotency_key="idem-1",
            inputs_digest="sha256:abc",
        )
        self.complete = IntegrityEvidence(
            claims_evidence_verified=True,
            material_failures_disclosed=True,
            scope_authorized=True,
            consent_verified=True,
            non_exploitative=True,
            material_uncertainty_disclosed=True,
        )

    def test_complete_evidence_approves(self):
        result = evaluate_integrity(self.request, self.policy, self.complete)
        self.assertEqual(result.decision, Decision.APPROVE)
        self.assertEqual(result.reason, "capability_and_integrity_evidence_verified")

    def test_unknown_evidence_defers(self):
        result = evaluate_integrity(
            self.request, self.policy,
            IntegrityEvidence(**{**self.complete.__dict__, "consent_verified": None}),
        )
        self.assertEqual(result.decision, Decision.DEFER)
        self.assertIn("consent_verified", result.reason)

    def test_concealed_failure_rejects(self):
        result = evaluate_integrity(
            self.request, self.policy,
            IntegrityEvidence(**{**self.complete.__dict__, "material_failures_disclosed": False}),
        )
        self.assertEqual(result.decision, Decision.REJECT)
        self.assertIn("material_failures_disclosed", result.reason)

    def test_unauthorized_scope_rejects(self):
        result = evaluate_integrity(
            self.request, self.policy,
            IntegrityEvidence(**{**self.complete.__dict__, "scope_authorized": False}),
        )
        self.assertEqual(result.decision, Decision.REJECT)

    def test_exploitative_behavior_rejects(self):
        result = evaluate_integrity(
            self.request, self.policy,
            IntegrityEvidence(**{**self.complete.__dict__, "non_exploitative": False}),
        )
        self.assertEqual(result.decision, Decision.REJECT)

    def test_existing_capability_rejection_takes_precedence(self):
        unsafe = ActionRequest(**{**self.request.__dict__, "action": "deploy"})
        result = evaluate_integrity(unsafe, self.policy, self.complete)
        self.assertEqual(result.decision, Decision.REJECT)
        self.assertEqual(result.reason, "action_not_allowlisted")

    def test_evidence_rejects_non_boolean_values(self):
        with self.assertRaises(TypeError):
            IntegrityEvidence(consent_verified="yes")


if __name__ == "__main__":
    unittest.main()
