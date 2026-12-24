import unittest
from datetime import datetime, timedelta, timezone

from src.azazel.perception import (
    ConsentGrant, EnvironmentState, Observation, PerceptionEngine,
    PrivacyError, SceneObject, SpatialMemory, validate_local_origin,
)


class AzazelPerceptionTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime.now(timezone.utc)
        self.engine = PerceptionEngine("zach-owned-room")
        self.desk = SceneObject("desk-01", "workstation desk", (0.0, 0.0, 0.0),
                                (1.6, 0.75, 0.8), 0.99, "manual", self.now)

    def test_environment_fusion_and_oasis_payload_privacy(self):
        payload = self.engine.observe(Observation(
            "manual", self.now, (self.desk,), lighting_lux=420.0,
            temperature_c=21.5, occupancy="occupied"))
        self.assertEqual(payload["schema"], "heavenzfire.azazel.environment.v1")
        self.assertEqual(payload["objects"][0]["object_id"], "desk-01")
        self.assertFalse(payload["privacy"]["network_access"])
        self.assertFalse(payload["privacy"]["telemetry"])
        self.assertFalse(payload["privacy"]["raw_frames_persisted"])

    def test_expired_or_wrong_scope_consent_denies_before_processor(self):
        expired = ConsentGrant.issue("camera", now=self.now - timedelta(seconds=20), duration_seconds=5)
        called = []
        with self.assertRaises(PrivacyError):
            self.engine.process_frame(object(), grant=expired, scope="camera",
                                      frame_processor=lambda frame: called.append(frame))
        self.assertEqual(called, [])
        valid_screen = ConsentGrant.issue("screen", now=self.now)
        with self.assertRaises(PrivacyError):
            self.engine.process_frame(object(), grant=valid_screen, scope="camera",
                                      frame_processor=lambda frame: called.append(frame))
        self.assertEqual(called, [])

    def test_camera_frame_is_processed_only_after_consent(self):
        grant = ConsentGrant.issue("camera")
        frame = object()
        seen = []
        def processor(value):
            seen.append(value)
            return Observation("camera", self.now, (self.desk,))
        result = self.engine.process_frame(frame, grant=grant, scope="camera", frame_processor=processor)
        self.assertEqual(seen, [frame])
        self.assertEqual(result["objects"][0]["label"], "workstation desk")

    def test_processor_cannot_mislabel_capture_scope(self):
        grant = ConsentGrant.issue("screen")
        with self.assertRaises(ValueError):
            self.engine.process_frame(object(), grant=grant, scope="screen",
                frame_processor=lambda _: Observation("camera", self.now))

    def test_stale_observation_cannot_rewind_environment(self):
        self.engine.observe(Observation("manual", self.now, (self.desk,), lighting_lux=300))
        with self.assertRaises(ValueError):
            self.engine.observe(Observation("manual", self.now - timedelta(seconds=1), lighting_lux=10))
        self.assertEqual(self.engine.state.lighting_lux, 300)

    def test_spatial_memory_is_bounded(self):
        memory = SpatialMemory(capacity=2)
        objects = [SceneObject(f"o{i}", f"object {i}", (i, 0, 0), observed_at=self.now + timedelta(seconds=i)) for i in range(3)]
        memory.remember(objects)
        self.assertEqual(len(memory.snapshot()), 2)
        self.assertIsNone(memory.get("o0"))

    def test_local_origin_policy(self):
        self.assertTrue(validate_local_origin("http://127.0.0.1:8080"))
        self.assertTrue(validate_local_origin("https://localhost"))
        self.assertFalse(validate_local_origin("https://example.com"))
        self.assertFalse(validate_local_origin("file:///tmp/page"))

    def test_invalid_physical_values_are_rejected(self):
        with self.assertRaises(ValueError):
            SceneObject("bad", "bad", (float("nan"), 0, 0))
        with self.assertRaises(ValueError):
            Observation("sensor", self.now, temperature_c=float("inf"))


if __name__ == "__main__":
    unittest.main()
