import unittest
from datetime import datetime, timezone
from hearth.rules_engine import InterlockState, RuleEngine, RuleValidationError, schedule_is_due

class RulesEngineTests(unittest.TestCase):
    def setUp(self):
        self.engine = RuleEngine(frozenset({"lamp-1", "thermostat-1"}))
        self.now = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)
        self.rule = {"id": "motion-lamp", "priority": 10, "trigger": "motion",
            "conditions": [{"key": "armed", "op": "eq", "value": True}],
            "actions": [{"device_id": "lamp-1", "command": "turn_on", "value": True}],
            "cooldown_seconds": 60}

    def test_rule_produces_plan_without_actuation(self):
        plans = self.engine.evaluate({"type": "motion"}, {"armed": True}, [self.rule], InterlockState(), self.now)
        self.assertEqual(len(plans), 1)
        self.assertTrue(plans[0].accepted)
        self.assertTrue(plans[0].requires_human_authorization)
        self.assertFalse(plans[0].physical_actuation_performed)
        self.assertEqual(plans[0].actions[0].device_id, "lamp-1")

    def test_emergency_stop_blocks_all_actions(self):
        plan = self.engine.evaluate({"type": "motion"}, {"armed": True}, [self.rule],
            InterlockState(emergency_stop=True), self.now)[0]
        self.assertFalse(plan.accepted)
        self.assertEqual(plan.blocked_by, ("emergency_stop",))
        self.assertEqual(plan.actions, ())

    def test_unknown_device_is_rejected(self):
        bad = {**self.rule, "actions": [{"device_id": "neighbor-device", "command": "turn_on", "value": True}]}
        with self.assertRaises(RuleValidationError):
            self.engine.evaluate({"type": "motion"}, {"armed": True}, [bad], InterlockState(), self.now)

    def test_level_range_is_enforced(self):
        with self.assertRaises(RuleValidationError):
            self.engine.plan_scene({"id": "bad", "actions": [
                {"device_id": "lamp-1", "command": "set_level", "value": 101}]}, InterlockState())

    def test_failed_interlock_does_not_consume_cooldown(self):
        blocked = self.engine.evaluate({"type": "motion"}, {"armed": True}, [self.rule],
            InterlockState(device_online=False), self.now)
        accepted = self.engine.evaluate({"type": "motion"}, {"armed": True}, [self.rule],
            InterlockState(), self.now)
        self.assertFalse(blocked[0].accepted)
        self.assertTrue(accepted[0].accepted)

    def test_cooldown_is_deterministic(self):
        self.engine.evaluate({"type": "motion"}, {"armed": True}, [self.rule], InterlockState(), self.now)
        later = self.engine.evaluate({"type": "motion"}, {"armed": True}, [self.rule], InterlockState(),
            datetime(2026, 12, 14, 12, 0, 30, tzinfo=timezone.utc))
        self.assertEqual(later, ())

    def test_scene_is_atomic_when_interlock_fails(self):
        plan = self.engine.plan_scene({"id": "night", "actions": [
            {"device_id": "lamp-1", "command": "turn_off", "value": False},
            {"device_id": "thermostat-1", "command": "set_target", "value": 19}]},
            InterlockState(config_trusted=False))
        self.assertFalse(plan.accepted)
        self.assertEqual(plan.actions, ())
        self.assertIn("configuration_untrusted", plan.blocked_by)

    def test_schedule_once_per_local_date(self):
        schedule = {"enabled": True, "at": "07:30"}
        now = datetime(2026, 12, 14, 7, 30, tzinfo=timezone.utc)
        self.assertTrue(schedule_is_due(schedule, now))
        self.assertFalse(schedule_is_due(schedule, now, "2026-12-14"))
        self.assertFalse(schedule_is_due({"enabled": False, "at": "07:30"}, now))

    def test_naive_schedule_time_is_rejected(self):
        with self.assertRaises(RuleValidationError):
            schedule_is_due({"at": "07:30"}, datetime(2026, 12, 14, 7, 30))

if __name__ == "__main__":
    unittest.main()
