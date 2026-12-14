import unittest
from robotics.iot15.safety import JointLimit, JointSample, MotionRequest, SafetyGate

class SafetyGateTests(unittest.TestCase):
    def setUp(self):
        self.limits = [JointLimit("j1", -1.0, 1.0, 2.0, 5.0)]
        self.gate = SafetyGate(self.limits, watchdog_timeout_s=0.25)
        self.gate.observe_state([JointSample(0.0, 0.0, 0.0)], 10.0)
    def reset(self):
        self.assertTrue(self.gate.reset(operator_authorized=True, physical_estop_released=True, state_valid=True).allowed)
    def request(self, **kwargs):
        values = dict(positions=(0.5,), velocities=(0.2,), efforts=(1.0,), operator_authorized=True)
        values.update(kwargs); return MotionRequest(**values)
    def test_boot_is_fail_closed(self):
        self.assertFalse(SafetyGate(self.limits).authorize(self.request(), now_s=10.0).allowed)
    def test_requires_all_reset_conditions(self):
        self.assertFalse(self.gate.reset(operator_authorized=False, physical_estop_released=True, state_valid=True).allowed)
        self.assertTrue(self.gate.estop_latched)
    def test_authorizes_bounded_fresh_simulation_command(self):
        self.reset(); self.assertTrue(self.gate.authorize(self.request(), now_s=10.1).allowed)
    def test_rejects_physical_actuation(self):
        self.reset(); self.assertEqual(self.gate.authorize(self.request(simulation_only=False), now_s=10.1).reason, "physical_actuation_disabled_in_iot15")
    def test_requires_operator_authorization(self):
        self.reset(); self.assertEqual(self.gate.authorize(self.request(operator_authorized=False), now_s=10.1).reason, "operator_authorization_required")
    def test_watchdog_expiry_latches_estop(self):
        self.reset(); result = self.gate.authorize(self.request(), now_s=10.3)
        self.assertEqual(result.reason, "joint_state_watchdog_expired"); self.assertTrue(self.gate.estop_latched)
    def test_bad_state_latches_estop(self):
        result = self.gate.observe_state([JointSample(2.0, 0.0, 0.0)], 11.0)
        self.assertFalse(result.allowed); self.assertTrue(self.gate.estop_latched)
    def test_command_limits_and_vector_lengths(self):
        self.reset()
        self.assertEqual(self.gate.authorize(self.request(positions=(1.1,)), now_s=10.1).reason, "command_position_limit")
        self.assertEqual(self.gate.authorize(self.request(positions=()), now_s=10.1).reason, "joint_vector_length_mismatch")
    def test_non_finite_command_rejected(self):
        self.reset(); self.assertEqual(self.gate.authorize(self.request(velocities=(float("nan"),)), now_s=10.1).reason, "non_finite_command")
    def test_emergency_stop_is_latched(self):
        self.reset(); self.gate.emergency_stop("test")
        self.assertFalse(self.gate.authorize(self.request(), now_s=10.1).allowed); self.assertTrue(self.gate.estop_latched)

if __name__ == "__main__": unittest.main()
