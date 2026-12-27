import unittest

from autonomy import (
    ActionRequest, BoundedEventQueue, CapabilityPolicy, Decision,
    ResourceBudget, Task, evaluate,
)


class PolicyTests(unittest.TestCase):
    def setUp(self):
        self.policy = CapabilityPolicy(
            allowed_actions=frozenset({"lint", "unit_test", "format"}),
            allowed_capabilities=frozenset({"repo_read", "isolated_workspace"}),
            budget=ResourceBudget(120, 1024, 0),
        )
        self.request = ActionRequest(
            task_id="task-1", action="unit_test", capability="isolated_workspace",
            cpu_seconds=30, memory_mb=256, idempotency_key="idem-1",
            inputs_digest="sha256:abc",
        )

    def test_approved_within_envelope(self):
        self.assertEqual(evaluate(self.request, self.policy).decision, Decision.APPROVE)

    def test_unknown_action_rejected(self):
        req = ActionRequest(**{**self.request.__dict__, "action": "deploy"})
        record = evaluate(req, self.policy)
        self.assertEqual(record.decision, Decision.REJECT)
        self.assertEqual(record.reason, "action_not_allowlisted")

    def test_missing_evidence_defers(self):
        req = ActionRequest(**{**self.request.__dict__, "inputs_digest": ""})
        self.assertEqual(evaluate(req, self.policy).decision, Decision.DEFER)

    def test_external_effect_rejected(self):
        req = ActionRequest(**{**self.request.__dict__, "externally_consequential": True})
        self.assertEqual(evaluate(req, self.policy).decision, Decision.REJECT)

    def test_budget_exceeded_rejected(self):
        req = ActionRequest(**{**self.request.__dict__, "cpu_seconds": 121})
        self.assertEqual(evaluate(req, self.policy).decision, Decision.REJECT)


class QueueTests(unittest.TestCase):
    def test_priority_and_stable_tie_break(self):
        queue = BoundedEventQueue(3)
        queue.enqueue(Task("z", "event-z", 2, "digest-z"))
        queue.enqueue(Task("b", "event-b", 5, "digest-b"))
        queue.enqueue(Task("a", "event-a", 5, "digest-a"))
        self.assertEqual([queue.claim().task_id for _ in range(3)], ["a", "b", "z"])

    def test_duplicate_event_is_suppressed(self):
        queue = BoundedEventQueue(2)
        task = Task("a", "event-a", 1, "digest-a")
        self.assertTrue(queue.enqueue(task))
        self.assertFalse(queue.enqueue(task))

    def test_event_key_payload_conflict_rejected(self):
        queue = BoundedEventQueue(2)
        queue.enqueue(Task("a", "event-a", 1, "digest-a"))
        with self.assertRaisesRegex(ValueError, "different_payload"):
            queue.enqueue(Task("b", "event-a", 1, "digest-b"))

    def test_capacity_is_bounded(self):
        queue = BoundedEventQueue(1)
        queue.enqueue(Task("a", "event-a", 1, "digest-a"))
        with self.assertRaises(OverflowError):
            queue.enqueue(Task("b", "event-b", 1, "digest-b"))

    def test_capacity_must_be_a_positive_integer(self):
        for capacity in (1.5, True, "2"):
            with self.subTest(capacity=capacity):
                with self.assertRaisesRegex(ValueError, "max_pending must be an integer"):
                    BoundedEventQueue(capacity)
        with self.assertRaisesRegex(ValueError, "at least 1"):
            BoundedEventQueue(0)

    def test_empty_queue_returns_none(self):
        self.assertIsNone(BoundedEventQueue(1).claim())


if __name__ == "__main__":
    unittest.main()
