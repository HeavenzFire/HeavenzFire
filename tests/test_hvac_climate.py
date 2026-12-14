import math
import unittest

from heavenzfire_hvac import ClimateController, ClimatePolicy, SensorReading

NOW = 1_800_000_000.0


def reading(value, age=0, valid=True):
    return SensorReading(value=value, observed_at=NOW - age, valid=valid)


class ClimatePolicyTests(unittest.TestCase):
    def test_rejects_nonfinite_policy_values(self):
        with self.assertRaises(ValueError):
            ClimatePolicy(occupied_heat_c=math.nan)

    def test_rejects_inverted_equipment_bounds(self):
        with self.assertRaises(ValueError):
            ClimatePolicy(equipment_min_c=30, equipment_max_c=20)

    def test_rejects_nonpositive_sensor_age(self):
        with self.assertRaises(ValueError):
            ClimatePolicy(max_sensor_age_seconds=0)


class ClimateControllerTests(unittest.TestCase):
    def setUp(self):
        self.controller = ClimateController()

    def test_heats_when_occupied_and_cold(self):
        result = self.controller.evaluate(now=NOW, indoor_c=reading(18), occupied=True)
        self.assertEqual((result.mode, result.target_c), ("heat", 20.0))
        self.assertTrue(result.safe)

    def test_cools_when_occupied_and_hot(self):
        result = self.controller.evaluate(now=NOW, indoor_c=reading(27), occupied=True)
        self.assertEqual((result.mode, result.target_c), ("cool", 25.0))

    def test_vacant_schedule_uses_setback(self):
        result = self.controller.evaluate(now=NOW, indoor_c=reading(16), occupied=False)
        self.assertEqual((result.mode, result.target_c), ("heat", 17.0))
        self.assertIn("vacant", result.reason)

    def test_deadband_turns_recommendation_off(self):
        result = self.controller.evaluate(now=NOW, indoor_c=reading(22), occupied=True)
        self.assertEqual(result.mode, "off")
        self.assertIsNone(result.target_c)

    def test_stale_indoor_sensor_fails_closed(self):
        result = self.controller.evaluate(now=NOW, indoor_c=reading(18, age=301), occupied=True)
        self.assertEqual(result.mode, "off")
        self.assertFalse(result.safe)
        self.assertIsNone(result.target_c)

    def test_invalid_indoor_sensor_fails_closed(self):
        result = self.controller.evaluate(now=NOW, indoor_c=reading(18, valid=False), occupied=True)
        self.assertFalse(result.safe)
        self.assertEqual(result.mode, "off")

    def test_future_dated_sensor_fails_closed(self):
        result = self.controller.evaluate(
            now=NOW, indoor_c=SensorReading(18, NOW + 1), occupied=True
        )
        self.assertFalse(result.safe)

    def test_nonfinite_sensor_fails_closed(self):
        result = self.controller.evaluate(now=NOW, indoor_c=reading(math.inf), occupied=True)
        self.assertFalse(result.safe)

    def test_freeze_risk_emits_bounded_heat_recommendation(self):
        result = self.controller.evaluate(now=NOW, indoor_c=reading(4), occupied=False)
        self.assertEqual(result.mode, "heat")
        self.assertEqual(result.target_c, 7.0)
        self.assertIn("independent hardware", result.reason)

    def test_manual_override_is_clamped_to_equipment_envelope(self):
        result = self.controller.evaluate(
            now=NOW, indoor_c=reading(18), occupied=True, manual_target_c=100
        )
        self.assertEqual(result.target_c, 32.0)
        self.assertEqual(result.reason, "bounded manual override")

    def test_nonfinite_manual_override_fails_safe(self):
        result = self.controller.evaluate(
            now=NOW, indoor_c=reading(18), occupied=True, manual_target_c=math.nan
        )
        self.assertFalse(result.safe)
        self.assertEqual(result.mode, "off")

    def test_air_quality_alerts_are_local_threshold_signals(self):
        result = self.controller.evaluate(
            now=NOW, indoor_c=reading(22), occupied=True,
            co2_ppm=reading(1200), pm25_ug_m3=reading(20), voc_index=reading(300),
        )
        self.assertEqual(
            {alert.sensor for alert in result.alerts},
            {"co2_ppm", "pm25_ug_m3", "voc_index"},
        )

    def test_stale_air_quality_reading_is_not_alerted(self):
        result = self.controller.evaluate(
            now=NOW, indoor_c=reading(22), occupied=True, co2_ppm=reading(1500, age=301)
        )
        self.assertEqual(result.alerts, ())

    def test_sensor_bundle_status_is_sorted_and_deterministic(self):
        status = self.controller.validate_sensor_bundle(
            {"z": reading(1), "a": reading(2, age=301)}, now=NOW, max_age_seconds=300
        )
        self.assertEqual(list(status), ["a", "z"])
        self.assertEqual(status, {"a": "invalid_or_stale", "z": "fresh"})

    def test_no_network_or_actuator_api_is_exposed(self):
        self.assertFalse(hasattr(self.controller, "connect"))
        self.assertFalse(hasattr(self.controller, "actuate"))
        self.assertFalse(hasattr(self.controller, "publish"))


if __name__ == "__main__":
    unittest.main()
