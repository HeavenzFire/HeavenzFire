import hashlib, hmac, unittest
from heavenzfire_iot.matter_thread import DeviceIdentity, EgressPolicy, EventJournal, FractalNode, HealthState, SeraphimWatcher, SovereignRuntime, UpdateManifest, verify_update_signature
from heavenzfire_iot.matter_thread.adapters import AdapterEvent, OfflineQueue

class PolicyTests(unittest.TestCase):
    def identity(self, owner="zach"):
        return DeviceIdentity("lamp-01", owner, "https://home.zach.invalid", "sha256:example", ("matter", "thread"))

    def test_default_deny_and_exact_allowlist(self):
        policy = EgressPolicy(["https://home.zach.invalid"])
        self.assertTrue(policy.allows("https://home.zach.invalid"))
        self.assertFalse(policy.allows("https://other.invalid"))
        self.assertFalse(EgressPolicy().allows("https://home.zach.invalid"))
        self.assertFalse(policy.allows("https://home.zach.invalid.evil"))

    def test_reject_wildcard_and_path(self):
        for origin in ("https://*.invalid", "https://home.invalid/path", "http://localhost.evil", "http://127.0.0.1.attacker"):
            with self.subTest(origin=origin), self.assertRaises(ValueError):
                EgressPolicy([origin])

    def test_loopback_allowed_only_exact_host(self):
        policy = EgressPolicy(["http://localhost:8765"])
        self.assertTrue(policy.allows("http://localhost:8765"))
        self.assertFalse(policy.allows("http://localhost.evil:8765"))

    def test_owner_scope(self):
        with self.assertRaises(PermissionError): SovereignRuntime("zach").commission(self.identity("other"))

    def test_rekey_requires_explicit_flow(self):
        runtime = SovereignRuntime("zach"); runtime.commission(self.identity())
        changed = DeviceIdentity("lamp-01", "zach", "https://home.zach.invalid", "sha256:changed", ("matter",))
        with self.assertRaises(PermissionError): runtime.commission(changed)

    def test_unknown_device_denied(self):
        runtime = SovereignRuntime("zach", EgressPolicy(["https://home.zach.invalid"]))
        self.assertFalse(runtime.authorize_transport("unknown", "https://home.zach.invalid"))

    def test_denial_is_watched_and_isolates(self):
        runtime = SovereignRuntime("zach"); runtime.commission(self.identity())
        self.assertFalse(runtime.authorize_transport("lamp-01", "https://unexpected.invalid"))
        self.assertEqual(runtime.watcher.health("lamp-01"), HealthState.ISOLATED)
        self.assertEqual(runtime.journal.snapshot()[-1]["type"], "egress_denied")

    def test_offline_online_status(self):
        runtime = SovereignRuntime("zach"); runtime.set_online(False)
        self.assertFalse(runtime.status()["online"]); self.assertFalse(runtime.status()["telemetry"])
        runtime.set_online(True); self.assertTrue(runtime.status()["online"])

class StructureAndUpdateTests(unittest.TestCase):
    def test_fractal_parent_child(self):
        parent, child = FractalNode("fabric", "fabric"), FractalNode("edge", "edge")
        parent.attach(child)
        self.assertIn("edge", parent.children); self.assertEqual(child.parent_id, "fabric")

    def test_signed_payload_reference(self):
        payload, key = b"firmware-image", b"test-key"; digest = hashlib.sha256(payload).hexdigest()
        signature = hmac.new(key, digest.encode("ascii"), hashlib.sha256).hexdigest()
        manifest = UpdateManifest("lamp-01", "1.2.3", digest, signature)
        self.assertTrue(verify_update_signature(manifest, payload, key))
        self.assertFalse(verify_update_signature(manifest, b"tampered", key))

    def test_bounded_offline_queue(self):
        queue = OfflineQueue(1); event = AdapterEvent("lamp-01", "matter", "state", {"on": True})
        queue.put(event)
        with self.assertRaises(OverflowError): queue.put(event)
        self.assertEqual(queue.get(), event)

    def test_watcher_defaults_offline(self):
        self.assertEqual(SeraphimWatcher(EventJournal()).health("missing"), HealthState.OFFLINE)

if __name__ == "__main__": unittest.main()
