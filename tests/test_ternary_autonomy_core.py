import unittest

from autonomy_core import (
    ActionPolicy, AgentRuntime, Budget, TaskSpec, TaskStatus, Ternary, classify,
)


class TernaryTests(unittest.TestCase):
    def test_three_state_mapping(self):
        self.assertEqual(classify(-0.2, 0.1), Ternary.NEGATIVE)
        self.assertEqual(classify(0.0, 0.1), Ternary.NEUTRAL)
        self.assertEqual(classify(0.2, 0.1), Ternary.POSITIVE)

    def test_negative_threshold_rejected(self):
        with self.assertRaises(ValueError):
            classify(1, -0.1)


class RuntimeTests(unittest.TestCase):
    def runtime(self, attempts=2):
        runtime = AgentRuntime(ActionPolicy(
            allowed_actions=frozenset({"analyze", "test"}),
            budget=Budget(max_tasks=4, max_payload_bytes=2048, max_attempts=attempts),
        ))
        runtime.register_handler("analyze", lambda payload, seed: payload["x"] + seed)
        return runtime

    def test_deterministic_task_digest_and_execution(self):
        task = TaskSpec("t1", "analyze", {"x": 3}, seed=4)
        self.assertEqual(task.digest, TaskSpec("t1", "analyze", {"x": 3}, seed=4).digest)
        runtime = self.runtime()
        runtime.submit(task)
        self.assertEqual(runtime.run_one(), ("t1", 7))
        self.assertEqual(runtime.status("t1"), TaskStatus.SUCCEEDED)

    def test_priority_and_stable_tie_break(self):
        runtime = self.runtime()
        runtime.submit(TaskSpec("b", "analyze", {"x": 1}, priority=1))
        runtime.submit(TaskSpec("a", "analyze", {"x": 2}, priority=1))
        self.assertEqual(runtime.run_one()[0], "a")

    def test_idempotency_key_deduplicates(self):
        runtime = self.runtime()
        first = TaskSpec("first", "analyze", {"x": 1}, idempotency_key="same")
        second = TaskSpec("second", "analyze", {"x": 99}, idempotency_key="same")
        self.assertEqual(runtime.submit(first), "first")
        self.assertEqual(runtime.submit(second), "first")
        self.assertEqual(runtime.run_one(), ("first", 1))

    def test_disallowed_action_is_quarantined(self):
        runtime = self.runtime()
        with self.assertRaises(PermissionError):
            runtime.submit(TaskSpec("unsafe", "deploy"))
        self.assertIn("unsafe", runtime.quarantined_tasks)

    def test_retry_budget_quarantines_repeated_failure(self):
        runtime = AgentRuntime(ActionPolicy(
            allowed_actions=frozenset({"test"}),
            budget=Budget(max_attempts=2),
        ))
        calls = []
        def broken(payload, seed):
            calls.append(seed)
            raise RuntimeError("expected test failure")
        runtime.register_handler("test", broken)
        runtime.submit(TaskSpec("flaky", "test", seed=9))
        self.assertEqual(runtime.run_one(), ("flaky", None))
        self.assertEqual(calls, [9, 9])
        self.assertEqual(runtime.status("flaky"), TaskStatus.QUARANTINED)

    def test_payload_budget_enforced(self):
        runtime = self.runtime()
        with self.assertRaises(ValueError):
            runtime.submit(TaskSpec("large", "analyze", {"blob": "x" * 3000}))

    def test_audit_sequence_is_monotonic(self):
        runtime = self.runtime()
        runtime.submit(TaskSpec("audit", "analyze", {"x": 1}))
        runtime.run_one()
        self.assertEqual(
            [event.sequence for event in runtime.audit_log],
            list(range(1, len(runtime.audit_log) + 1)),
        )


if __name__ == "__main__":
    unittest.main()
