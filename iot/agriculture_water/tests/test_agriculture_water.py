import json
import unittest
import zlib

from agriculture_water import (
    IrrigationPolicy,
    LocalMonitor,
    LoRaPayloadError,
    SensorReading,
    decode_lora_payload,
    encode_lora_payload,
    evaluate_reading,
)


class ModelTests(unittest.TestCase):
    def test_rejects_out_of_range_and_boolean_sensor_values(self):
        with self.assertRaises(ValueError):
            SensorReading("node-1", 1, 100, soil_moisture_pct=101)
        with self.assertRaises(ValueError):
            SensorReading("node-1", 1, 100, soil_moisture_pct=True)

    def test_rejects_invalid_identity_and_sequence(self):
        for args in [("", 1), ("node 1", 1), ("node-1", -1)]:
            with self.subTest(args=args), self.assertRaises(ValueError):
                SensorReading(args[0], args[1], 100)


class ProtocolTests(unittest.TestCase):
    def setUp(self):
        self.reading = SensorReading(
            "field-node-01", 7, 1_797_278_400,
            soil_moisture_pct=21.5, soil_temperature_c=18.2,
            tank_level_pct=43.0, flow_lpm=0.0, pressure_kpa=180.0, rain_mm=0.0,
        )

    def test_round_trip(self):
        self.assertEqual(decode_lora_payload(encode_lora_payload(self.reading)), self.reading)

    def test_detects_corruption(self):
        packet = json.loads(encode_lora_payload(self.reading))
        packet["sensors"]["soil_moisture_pct"] = 99
        with self.assertRaisesRegex(LoRaPayloadError, "CRC32 mismatch"):
            decode_lora_payload(json.dumps(packet).encode())

    def test_rejects_unknown_fields_and_oversize(self):
        packet = json.loads(encode_lora_payload(self.reading))
        packet["unexpected"] = 1
        with self.assertRaises(LoRaPayloadError):
            decode_lora_payload(json.dumps(packet).encode())
        with self.assertRaises(LoRaPayloadError):
            decode_lora_payload(b"x" * 2049)

    def test_rejects_nan(self):
        packet = {
            "device_id": "n1", "sequence": 1, "observed_at": 1,
            "sensors": {"soil_moisture_pct": float("nan")}, "crc32": "00000000",
        }
        with self.assertRaises(LoRaPayloadError):
            decode_lora_payload(json.dumps(packet).encode())


class RuleTests(unittest.TestCase):
    def test_dry_soil_recommends_review_not_actuation(self):
        r = SensorReading("n1", 1, 100, soil_moisture_pct=10, tank_level_pct=80, pressure_kpa=200)
        self.assertEqual(evaluate_reading(r).recommendation, "IRRIGATION_REVIEW_REQUIRED")

    def test_rain_inhibits_irrigation(self):
        r = SensorReading("n1", 1, 100, soil_moisture_pct=10, rain_mm=5)
        self.assertEqual(evaluate_reading(r).recommendation, "DEFER_RAINFALL")

    def test_low_tank_holds_recommendation(self):
        r = SensorReading("n1", 1, 100, soil_moisture_pct=10, tank_level_pct=5)
        self.assertEqual(evaluate_reading(r).recommendation, "HOLD_WATER_SHORTAGE")

    def test_pressure_interlock(self):
        r = SensorReading("n1", 1, 100, soil_moisture_pct=10, pressure_kpa=10)
        self.assertEqual(evaluate_reading(r).recommendation, "HOLD_PRESSURE_OUT_OF_RANGE")

    def test_policy_threshold_validation(self):
        with self.assertRaises(ValueError):
            IrrigationPolicy(pressure_low_below_kpa=100, pressure_high_above_kpa=50)


class MonitorTests(unittest.TestCase):
    def test_accepts_then_blocks_replay(self):
        monitor = LocalMonitor()
        r = SensorReading("n1", 1, 1000, soil_moisture_pct=10)
        self.assertTrue(monitor.ingest(r, now_epoch=1000).accepted)
        result = monitor.ingest(r, now_epoch=1000)
        self.assertFalse(result.accepted)
        self.assertEqual(result.reason, "REPLAY_OR_OUT_OF_ORDER")

    def test_stale_and_future_data_rejected(self):
        monitor = LocalMonitor(max_age_seconds=10, future_skew_seconds=2)
        self.assertEqual(
            monitor.ingest(SensorReading("n1", 1, 1, soil_moisture_pct=10), now_epoch=20).reason,
            "STALE_READING",
        )
        self.assertEqual(
            monitor.ingest(SensorReading("n2", 1, 30, soil_moisture_pct=10), now_epoch=20).reason,
            "FUTURE_TIMESTAMP",
        )

    def test_alert_queue_deduplicates_and_is_bounded(self):
        monitor = LocalMonitor(alert_capacity=1)
        r = SensorReading("n1", 1, 100, soil_moisture_pct=10, tank_level_pct=1)
        monitor.ingest(r, now_epoch=100)
        self.assertEqual(len(monitor.alerts), 1)
        self.assertIsNotNone(monitor.alerts.pop())
        self.assertIsNone(monitor.alerts.pop())


if __name__ == "__main__":
    unittest.main()
