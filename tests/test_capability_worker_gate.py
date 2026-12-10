import unittest

from autonomy.policy import (
    ActionRequest, CapabilityPolicy, Decision, ResourceBudget,
)
from capability_independence.registry import Capability, ToolRegistry, ToolSpec
from capability_independence.worker_gate import evaluate_dispatch


class WorkerGateTests(unittest.TestCase):
    def setUp(self):
        self.policy = CapabilityPolicy(
            allowed_actions=frozenset({"read_document"}),
            allowed_capabilities=frozenset({"local_file_read"}),
            budget=ResourceBudget(max_cpu_seconds=10, max_memory_mb=256),
        )
        self.request = ActionRequest(
            task_id="task-1", action="read_document", capability="local_file_read",
            cpu_seconds=1, memory_mb=64, idempotency_key="idem-1",
            inputs_digest="sha256:abc",
        )
        self.registry = ToolRegistry([ToolSpec(
            "document-reader", frozenset({Capability.LOCAL_FILE_READ}),
            "Read a caller-selected document",
        )])

    def test_requires_both_policy_and_tool_grant(self):
        result = evaluate_dispatch(
            self.request, self.policy, self.registry, "document-reader",
            frozenset({Capability.LOCAL_FILE_READ}),
        )
        self.assertIs(result.decision, Decision.APPROVE)
        self.assertEqual(result.reason, "within_policy_and_cil_grants")

    def test_missing_tool_grant_rejects_even_when_policy_approves(self):
        result = evaluate_dispatch(
            self.request, self.policy, self.registry, "document-reader", frozenset(),
        )
        self.assertIs(result.decision, Decision.REJECT)
        self.assertEqual(result.reason, "cil_tool_capability_denied")

    def test_unknown_tool_fails_closed(self):
        result = evaluate_dispatch(
            self.request, self.policy, self.registry, "unregistered-tool",
            frozenset({Capability.LOCAL_FILE_READ}),
        )
        self.assertIs(result.decision, Decision.REJECT)

    def test_policy_defer_is_not_overridden_by_cil_grants(self):
        incomplete = ActionRequest(
            task_id="task-2", action="read_document", capability="local_file_read",
            cpu_seconds=1, memory_mb=64,
        )
        result = evaluate_dispatch(
            incomplete, self.policy, self.registry, "document-reader",
            frozenset({Capability.LOCAL_FILE_READ}),
        )
        self.assertIs(result.decision, Decision.DEFER)
        self.assertEqual(result.reason, "missing_idempotency_key")

    def test_unknown_capability_fails_closed(self):
        policy = CapabilityPolicy(
            allowed_actions=frozenset({"read_document"}),
            allowed_capabilities=frozenset({"made_up_capability"}),
            budget=ResourceBudget(max_cpu_seconds=10, max_memory_mb=256),
        )
        request = ActionRequest(
            task_id="task-3", action="read_document", capability="made_up_capability",
            cpu_seconds=1, memory_mb=64, idempotency_key="idem-3",
            inputs_digest="sha256:def",
        )
        result = evaluate_dispatch(request, policy, self.registry,
                                   "document-reader", frozenset())
        self.assertIs(result.decision, Decision.REJECT)
        self.assertEqual(result.reason, "unknown_cil_capability")

    def test_every_tool_requirement_must_be_granted(self):
        registry = ToolRegistry([ToolSpec(
            "reader-and-indexer",
            frozenset({Capability.LOCAL_FILE_READ, Capability.TEXT_EXTRACT}),
            "Read and extract selected text",
        )])
        result = evaluate_dispatch(
            self.request, self.policy, registry, "reader-and-indexer",
            frozenset({Capability.LOCAL_FILE_READ}),
        )
        self.assertIs(result.decision, Decision.REJECT)


if __name__ == "__main__":
    unittest.main()
