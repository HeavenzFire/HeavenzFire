import json
import tempfile
import unittest
from pathlib import Path
from unified_field.project_management import ProjectManager


class ProjectManagerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.pm = ProjectManager(Path(self.tmp.name) / "pm.db")
        self.project = self.pm.create_project("Q24", "offline-first")

    def tearDown(self):
        self.pm.close()
        self.tmp.cleanup()

    def test_projects_tasks_kanban_and_gantt(self):
        task = self.pm.create_task(self.project, "Design", status="todo",
                                   start_date="2026-12-14", due_date="2026-12-16",
                                   estimate_hours=4, priority=1)
        self.assertEqual(self.pm.kanban(self.project)["todo"][0]["task_id"], task)
        self.assertEqual(self.pm.gantt(self.project)[0]["due_date"], "2026-12-16")

    def test_dependencies_prevent_cycles_and_early_completion(self):
        first = self.pm.create_task(self.project, "A", status="todo")
        second = self.pm.create_task(self.project, "B", status="todo")
        self.pm.add_dependency(second, first)
        with self.assertRaisesRegex(ValueError, "prerequisites"):
            self.pm.set_status(second, "done")
        with self.assertRaisesRegex(ValueError, "cycle"):
            self.pm.add_dependency(first, second)
        self.pm.set_status(first, "done")
        self.pm.set_status(second, "done")

    def test_worker_hierarchy_quantum_to_macro(self):
        macro = self.pm.add_worker("Program", "macro")
        meso = self.pm.add_worker("Project", "meso", macro)
        micro = self.pm.add_worker("Team", "micro", meso)
        self.pm.add_worker("Atomic task", "quantum", micro)
        self.assertEqual([item["level"] for item in self.pm.hierarchy()],
                         ["macro", "meso", "micro", "quantum"])
        with self.assertRaisesRegex(ValueError, "higher hierarchy"):
            self.pm.add_worker("Bad parent", "macro", micro)

    def test_offline_bundle_roundtrip_and_idempotency(self):
        self.pm.create_task(self.project, "Sync")
        bundle = self.pm.export_events()
        other = ProjectManager(Path(self.tmp.name) / "other.db")
        try:
            first = other.import_events(bundle)
            second = other.import_events(bundle)
            self.assertEqual(first["imported"], len(bundle["events"]))
            self.assertEqual(second, {"imported": 0, "duplicates": len(bundle["events"])})
        finally:
            other.close()

    def test_sync_rejects_event_id_collision(self):
        self.pm.create_task(self.project, "Sync")
        bundle = self.pm.export_events()
        other = ProjectManager(Path(self.tmp.name) / "other.db")
        try:
            other.import_events(bundle)
            bad = json.loads(json.dumps(bundle))
            bad["events"][0]["payload_json"] = '{"name":"tampered"}'
            with self.assertRaisesRegex(ValueError, "conflict|canonical"):
                other.import_events(bad)
        finally:
            other.close()

    def test_validation(self):
        with self.assertRaises(ValueError):
            self.pm.create_task(self.project, "bad dates", start_date="2026-12-20",
                                due_date="2026-12-19")
        with self.assertRaises(ValueError):
            self.pm.create_task(self.project, "bad priority", priority=9)
        with self.assertRaises(ValueError):
            self.pm.create_task(self.project, "bad estimate", estimate_hours=float("nan"))


if __name__ == "__main__":
    unittest.main()
