from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import contextmanager
from unittest.mock import patch

import shared_registry as shared_registry_module
from pathlib import Path

from shared_registry import SharedTaskRegistry, TaskOwnershipError


class SharedRegistryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.registry = SharedTaskRegistry(Path(self.temp.name) / "shared")

    def tearDown(self):
        self.temp.cleanup()

    def test_submit_and_idempotency_key_prevent_duplicate_tasks(self):
        first = self.registry.submit("run Bell test", created_by="gpt-session-a",
                                     idempotency_key="quantum-bell-001")
        second = self.registry.submit("duplicate request", created_by="gpt-session-b",
                                      idempotency_key="quantum-bell-001")
        self.assertEqual(first["task_id"], second["task_id"])
        self.assertEqual(len(self.registry.list_tasks()), 1)

    def test_distinct_workers_claim_distinct_tasks(self):
        first = self.registry.submit("first", created_by="a")
        second = self.registry.submit("second", created_by="b")
        claimed_a = self.registry.claim_next("gpt-instance-1")
        claimed_b = self.registry.claim_next("gpt-instance-2")
        self.assertEqual(claimed_a["task_id"], first["task_id"])
        self.assertEqual(claimed_b["task_id"], second["task_id"])
        self.assertNotEqual(claimed_a["task_id"], claimed_b["task_id"])
        self.assertIsNone(self.registry.claim_next("gpt-instance-3"))

    def test_two_independent_processes_claim_unique_tasks(self):
        first = self.registry.submit("parallel one", created_by="test")
        second = self.registry.submit("parallel two", created_by="test")
        script = Path(__file__).with_name("shared_registry.py")
        root = str(self.registry.root)
        processes = [
            subprocess.Popen(
                [sys.executable, str(script), "--root", root, "claim",
                 "--owner", "process-a" if index == 0 else "process-b"],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True
            )
            for index in range(2)
        ]
        outputs = []
        for process in processes:
            stdout, stderr = process.communicate(timeout=15)
            self.assertEqual(process.returncode, 0, stderr)
            outputs.append(json.loads(stdout))
        ids = {item["task_id"] for item in outputs}
        self.assertEqual(ids, {first["task_id"], second["task_id"]})
        self.assertEqual(len(ids), 2)

    def test_claim_by_task_id_does_not_steal_another_workers_task(self):
        first = self.registry.submit("first", created_by="a")
        second = self.registry.submit("second", created_by="b")
        claimed = self.registry.claim_next("worker-b", task_id=second["task_id"])
        self.assertEqual(claimed["task_id"], second["task_id"])
        self.assertEqual(self.registry.list_tasks(status="queued")[0]["task_id"], first["task_id"])

    def test_only_current_owner_can_heartbeat_or_complete(self):
        task = self.registry.submit("owned work", created_by="a")
        self.registry.claim_next("gpt-instance-1")
        with self.assertRaises(TaskOwnershipError):
            self.registry.heartbeat(task["task_id"], "gpt-instance-2")
        completed = self.registry.complete(task["task_id"], "gpt-instance-1", {"verified": True})
        self.assertEqual(completed["status"], "completed")
        self.assertTrue(completed["result"]["verified"])

    def test_claim_lease_starts_after_lock_wait(self):
        self.registry.submit("lock contention lease", created_by="test")
        real_lock = shared_registry_module._exclusive_lock

        @contextmanager
        def delayed_lock(path, timeout):
            with real_lock(path, timeout):
                time.sleep(0.6)
                yield

        with patch.object(shared_registry_module, "_exclusive_lock", delayed_lock):
            claimed = self.registry.claim_next("worker-delayed", lease_seconds=5)

        self.assertIsNotNone(claimed)
        self.assertGreater(claimed["lease_epoch"] - time.time(), 4.7)
    def test_owner_whitespace_is_normalized_for_claim_and_completion(self):
        task = self.registry.submit("normalized owner", created_by="test")
        claimed = self.registry.claim_next(" worker-a ")
        self.assertEqual(claimed["owner"], "worker-a")
        completed = self.registry.complete(task["task_id"], " worker-a ", {"ok": True})
        self.assertEqual(completed["status"], "completed")

    def test_heartbeat_extends_lease_and_keeps_task_running(self):
        task = self.registry.submit("long task", created_by="a")
        claimed = self.registry.claim_next("worker-a", lease_seconds=30)
        renewed = self.registry.heartbeat(task["task_id"], "worker-a", lease_seconds=60)
        self.assertEqual(renewed["status"], "running")
        self.assertGreater(renewed["lease_epoch"], claimed["lease_epoch"])

    def test_failed_task_has_bounded_error_and_terminal_status(self):
        task = self.registry.submit("failure case", created_by="a")
        self.registry.claim_next("worker-a")
        failed = self.registry.fail(task["task_id"], "worker-a", "controlled test failure")
        self.assertEqual(failed["status"], "failed")
        self.assertEqual(failed["error"], "controlled test failure")
        self.assertIsNone(failed["owner"])


if __name__ == "__main__":
    unittest.main()
