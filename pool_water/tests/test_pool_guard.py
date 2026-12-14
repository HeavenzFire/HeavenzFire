import unittest
from datetime import datetime, timedelta, timezone

from pool_guard import (
    Policy, PoolSnapshot, Reading, SeraphimWatcher, Transport,
    authorize_egress, evaluate, parse_inbound,
)

NOW = datetime(2026, 12, 14, 22, 0, tzinfo=timezone.utc)


def r(value, age=0):
    return Reading(value, NOW - timedelta(seconds=age))


def healthy(**overrides):
    values = dict(
        observed_at=NOW, water_temp_c=r(27), air_temp_c=r(18), ph=r(7.4),
        free_chlorine_ppm=r(2), water_level_pct=r(80), leak_detected=False,
        pump_running=True, flow_proven=True, heater_fault=False,
    )
    values.update(overrides)
    return PoolSnapshot(**values)


class PoolGuardTests(unittest.TestCase):
    def test_healthy_state_allows_only_logical_heater_gate(self):
        d = evaluate(healthy())
        self.assertEqual(d.status, "READY")
        self.assertTrue(d.heater_enable_permitted)
        self.assertFalse(d.chemistry_dosing_permitted)
        self.assertFalse(d.remote_actuation_permitted)

    def test_heater_fails_closed_without_flow(self):
        d = evaluate(healthy(flow_proven=False))
        self.assertFalse(d.heater_enable_permitted)
        self.assertIn("flow_not_proven", d.inhibits)

    def test_heater_fails_closed_if_pump_stopped(self):
        self.assertFalse(evaluate(healthy(pump_running=False)).heater_enable_permitted)

    def test_leak_inhibits_heater_and_raises_alert(self):
        d = evaluate(healthy(leak_detected=True))
        self.assertFalse(d.heater_enable_permitted)
        self.assertIn("leak_detected", d.alerts)

    def test_low_level_inhibits_heater(self):
        self.assertIn("low_water_level", evaluate(healthy(water_level_pct=r(5))).inhibits)

    def test_stale_sensor_inhibits_heater(self):
        d = evaluate(healthy(ph=r(7.4, age=121)))
        self.assertFalse(d.heater_enable_permitted)
        self.assertIn("stale_or_invalid:ph", d.inhibits)

    def test_missing_sensor_fails_closed(self):
        d = evaluate(healthy(water_level_pct=None))
        self.assertFalse(d.heater_enable_permitted)
        self.assertIn("water_level_unverified", d.inhibits)

    def test_freeze_alert_recommends_operator_confirmed_circulation(self):
        d = evaluate(healthy(air_temp_c=r(1)))
        self.assertIn("freeze_risk", d.alerts)
        self.assertIn("REQUIRES_LOCAL_OPERATOR", d.pump_recommendation)
        self.assertFalse(d.remote_actuation_permitted)

    def test_freeze_with_leak_does_not_recommend_automatic_circulation(self):
        d = evaluate(healthy(air_temp_c=r(1), leak_detected=True))
        self.assertIn("NO_AUTOMATION", d.pump_recommendation)

    def test_ph_out_of_range_is_alert_not_dosing(self):
        d = evaluate(healthy(ph=r(8.2)))
        self.assertIn("chemistry_out_of_range:ph", d.alerts)
        self.assertFalse(d.chemistry_dosing_permitted)

    def test_chlorine_out_of_range_is_alert_not_dosing(self):
        d = evaluate(healthy(free_chlorine_ppm=r(0)))
        self.assertIn("chemistry_out_of_range:free_chlorine_ppm", d.alerts)
        self.assertFalse(d.chemistry_dosing_permitted)

    def test_unknown_leak_state_fails_closed(self):
        self.assertFalse(evaluate(healthy(leak_detected=None)).heater_enable_permitted)

    def test_unknown_heater_fault_state_fails_closed(self):
        self.assertFalse(evaluate(healthy(heater_fault=None)).heater_enable_permitted)

    def test_invalid_naive_clock_fails_closed(self):
        d = evaluate(PoolSnapshot(observed_at=datetime(2026, 12, 14)))
        self.assertEqual(d.status, "FAULT")
        self.assertFalse(d.heater_enable_permitted)

    def test_mqtt_and_coap_sensor_ingress(self):
        for transport in (Transport.MQTT, Transport.COAP):
            self.assertEqual(
                parse_inbound(transport, "pool/telemetry/ph", b"7.4"),
                {"ph": 7.4},
            )

    def test_command_topic_rejected(self):
        with self.assertRaises(ValueError):
            parse_inbound(Transport.MQTT, "pool/command/heater", b"true")

    def test_unknown_sensor_rejected(self):
        with self.assertRaises(ValueError):
            parse_inbound(Transport.COAP, "pool/telemetry/secret", b"1")

    def test_invalid_json_rejected(self):
        with self.assertRaises(ValueError):
            parse_inbound(Transport.MQTT, "pool/telemetry/ph", b"{oops")

    def test_payload_size_bounded(self):
        with self.assertRaises(ValueError):
            parse_inbound(Transport.MQTT, "pool/telemetry/ph", b"0" * 4097)

    def test_bool_rejected_for_numeric_field(self):
        with self.assertRaises(ValueError):
            parse_inbound(Transport.MQTT, "pool/telemetry/ph", b"true")

    def test_egress_default_deny(self):
        self.assertFalse(authorize_egress("broker.local"))
        self.assertFalse(authorize_egress("192.0.2.1"))

    def test_seraphim_watcher_is_deterministic(self):
        watcher = SeraphimWatcher()
        self.assertEqual(watcher.inspect(healthy()), watcher.inspect(healthy()))

    def test_policy_can_tighten_sensor_freshness(self):
        d = evaluate(healthy(ph=r(7.4, age=10)), Policy(max_sensor_age_seconds=5))
        self.assertFalse(d.heater_enable_permitted)


if __name__ == "__main__":
    unittest.main(verbosity=2)
