import hashlib
import unittest

from compute.cluster import LocalComputeScheduler, Resources, Task, Worker


def task(name, *, priority=0, resources=None, parent=None, depth=0, labels=()):
    digest = hashlib.sha256(name.encode()).hexdigest()
    return Task(name, digest, resources or Resources(), priority, frozenset(labels), parent, depth)


class ComputeFabricTests(unittest.TestCase):
    def worker(self, name="node-a", *, cpu=2000, mem=4096, gpu=1, energy=1000, labels=()):
        return Worker(name, Resources(cpu, mem, gpu, 0), energy, labels=frozenset(labels))

    def test_priority_and_deterministic_worker_selection(self):
        s = LocalComputeScheduler()
        s.register_worker(self.worker("node-b"))
        s.register_worker(self.worker("node-a"))
        s.submit(task("low", priority=1))
        s.submit(task("high", priority=9))
        self.assertEqual(s.claim()["task_id"], "high")
        self.assertEqual(s.tasks["high"]["worker_id"], "node-a")

    def test_resource_capacity_and_offline_worker(self):
        s = LocalComputeScheduler()
        s.register_worker(self.worker(cpu=500))
        s.submit(task("too-big", resources=Resources(600, 128, 0, 1)))
        self.assertIsNone(s.claim())
        s.set_worker_online("node-a", False)
        self.assertIsNone(s.claim())

    def test_energy_reserved_then_reconciled(self):
        s = LocalComputeScheduler()
        s.register_worker(self.worker(energy=20))
        s.submit(task("job", resources=Resources(100, 128, 0, 8)))
        lease = s.claim()
        self.assertEqual(lease["reserved_energy_mwh"], 8)
        s.complete("job", actual_energy_mwh=12)
        self.assertEqual(s.workers["node-a"].energy_used_mwh, 12)
        self.assertEqual(s.workers["node-a"].active_cpu_millicores, 0)

    def test_energy_overrun_fails_closed_without_releasing_lease(self):
        s = LocalComputeScheduler()
        s.register_worker(self.worker(energy=10))
        s.submit(task("job", resources=Resources(100, 128, 0, 8)))
        s.claim()
        with self.assertRaisesRegex(ValueError, "actual_energy_exceeds_worker_budget"):
            s.complete("job", actual_energy_mwh=11)
        self.assertEqual(s.tasks["job"]["status"], "leased")

    def test_idempotency_and_payload_conflict(self):
        s = LocalComputeScheduler()
        first = task("same")
        self.assertTrue(s.submit(first))
        self.assertFalse(s.submit(first))
        with self.assertRaisesRegex(ValueError, "task_id_reused"):
            s.submit(Task("same", "f" * 64))

    def test_fractal_lineage_fanout_and_depth(self):
        s = LocalComputeScheduler(max_fractal_depth=1, max_children=2)
        s.register_worker(self.worker())
        s.submit(task("root"))
        self.assertEqual(s.spawn_children("root", [
            task("child-a", parent="root", depth=1),
            task("child-b", parent="root", depth=1)]), 2)
        with self.assertRaisesRegex(ValueError, "fanout"):
            s.spawn_children("root", [task("child-c", parent="root", depth=1)])
        with self.assertRaisesRegex(ValueError, "depth"):
            s.submit(task("grandchild", parent="child-a", depth=2))

    def test_fractal_child_batch_validation_is_atomic(self):
        s = LocalComputeScheduler(max_fractal_depth=1, max_children=3)
        s.submit(task("root"))
        with self.assertRaisesRegex(ValueError, "not_unique"):
            s.spawn_children("root", [
                task("same-child", parent="root", depth=1),
                task("same-child", parent="root", depth=1)])
        self.assertEqual(s.tasks["root"]["children"], [])
        self.assertEqual([entry[2].task_id for entry in s.pending], ["root"])
    def test_unknown_parent_and_invalid_worker_ids(self):
        s = LocalComputeScheduler()
        with self.assertRaisesRegex(ValueError, "parent_task_unknown"):
            s.submit(task("orphan", parent="missing", depth=1))
        with self.assertRaisesRegex(ValueError, "worker_id_invalid"):
            s.register_worker(self.worker("../escape"))

    def test_queue_bound(self):
        s = LocalComputeScheduler(max_pending=1)
        s.submit(task("one"))
        with self.assertRaises(OverflowError):
            s.submit(task("two"))


if __name__ == "__main__":
    unittest.main()
