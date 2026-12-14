import unittest
from q8_migration import Phase, QuotaGate, advance_phase, batch_count, digest_bytes, rollback_target

class QuotaGateTests(unittest.TestCase):
    def test_request_limit_pauses_without_bypass(self):
        gate = QuotaGate(request_limit=2, window_seconds=60, max_inflight=4)
        self.assertTrue(gate.try_start(0).admitted); gate.finish()
        self.assertTrue(gate.try_start(1).admitted); gate.finish()
        result = gate.try_start(2)
        self.assertFalse(result.admitted)
        self.assertEqual(result.reason, "quota_window_exhausted")
        self.assertTrue(gate.try_start(60).admitted)

    def test_concurrency_is_bounded(self):
        gate = QuotaGate(request_limit=10, window_seconds=60, max_inflight=1)
        self.assertTrue(gate.try_start(0).admitted)
        self.assertEqual(gate.try_start(0).reason, "concurrency_limit")
        gate.finish()
        self.assertTrue(gate.try_start(0).admitted)

    def test_finish_without_admission_fails(self):
        with self.assertRaises(RuntimeError): QuotaGate(1, 10, 1).finish()

    def test_invalid_limits_fail_closed(self):
        with self.assertRaises(ValueError): QuotaGate(0, 10, 1)

class MigrationTests(unittest.TestCase):
    def test_batch_count(self):
        self.assertEqual(batch_count(0, 10), 0)
        self.assertEqual(batch_count(21, 10), 3)
        with self.assertRaises(ValueError): batch_count(1, 0)

    def test_digest_is_deterministic_and_content_sensitive(self):
        self.assertEqual(digest_bytes(b"memory"), digest_bytes(b"memory"))
        self.assertNotEqual(digest_bytes(b"memory"), digest_bytes(b"Memory"))

    def test_phase_requires_evidence_and_advances_one_step(self):
        with self.assertRaises(ValueError): advance_phase(Phase.PREFLIGHT, Phase.STAGED, [])
        phase = advance_phase(Phase.PREFLIGHT, Phase.STAGED, {"inventory_signed", "capacity_reserved", "rollback_snapshot_verified"})
        self.assertEqual(phase, Phase.STAGED)
        with self.assertRaises(ValueError): advance_phase(Phase.STAGED, Phase.LOAD_READY, set())

    def test_cutover_requires_human_and_independent_approval(self):
        with self.assertRaises(ValueError): advance_phase(Phase.VALIDATED, Phase.CUTOVER, {"zach_approval"})
        result = advance_phase(Phase.VALIDATED, Phase.CUTOVER, {"zach_approval", "rollback_drill_passed", "muse_verification"})
        self.assertEqual(result, Phase.CUTOVER)

    def test_rollback_is_terminal_and_points_to_previous_runtime(self):
        self.assertEqual(advance_phase(Phase.LOAD_READY, Phase.ROLLED_BACK, set()), Phase.ROLLED_BACK)
        with self.assertRaises(ValueError): advance_phase(Phase.ROLLED_BACK, Phase.PREFLIGHT, set())
        self.assertEqual(rollback_target("runtime-v1", "runtime-v2"), "runtime-v1")
        with self.assertRaises(ValueError): rollback_target("runtime-v2", "runtime-v2")

if __name__ == "__main__":
    unittest.main()
