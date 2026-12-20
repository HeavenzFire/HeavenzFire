import sys
import threading
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "adapters"))
from legion_core import DeviceIdentity, Policy
from mqtt_adapter import MQTTAdapter, SimulatedMQTTBroker
from coap_adapter import CoAPAdapter, SimulatedCoAPServer


def policy():
    p = Policy(owner_id="zach-owner")
    p.enroll(DeviceIdentity("sensor-01", "test-fingerprint", "zach-owner"))
    p.mqtt_topic_prefixes["sensor-01"] = ("home/sensor-01",)
    p.coap_resources["sensor-01"] = ("/v1/temperature",)
    return p


class MQTTAdapterTests(unittest.TestCase):
    def test_simulated_publish_and_subscribe(self):
        p = policy(); broker = SimulatedMQTTBroker(p); seen = []
        broker.subscribe("sensor-01", "home/sensor-01/telemetry", lambda t, b: seen.append((t,b)))
        broker.publish("sensor-01", "home/sensor-01/telemetry", b"21.5")
        self.assertEqual(seen, [("home/sensor-01/telemetry", b"21.5")])

    def test_simulated_broker_denies_unknown_device(self):
        broker = SimulatedMQTTBroker(policy())
        with self.assertRaises(PermissionError):
            broker.publish("unknown", "home/sensor-01/telemetry", b"x")

    def test_adapter_denies_topic_before_transport(self):
        adapter = MQTTAdapter(policy(), "sensor-01")
        with self.assertRaises(PermissionError):
            adapter.publish("home/admin", b"x")

    def test_adapter_requires_explicit_transport(self):
        adapter = MQTTAdapter(policy(), "sensor-01")
        with self.assertRaises(RuntimeError):
            adapter.publish("home/sensor-01/telemetry", b"x")


class CoAPAdapterTests(unittest.TestCase):
    def test_udp_loopback_get(self):
        p = policy(); server = SimulatedCoAPServer(p, "sensor-01")
        try:
            worker = threading.Thread(target=server.serve_once, daemon=True)
            worker.start()
            response = CoAPAdapter(p, "sensor-01").request(*server.address, "GET", "/v1/temperature")
            worker.join(2)
            self.assertEqual(response[1], 0x45)
            self.assertTrue(response.endswith(b"ok"))
        finally:
            server.close()

    def test_udp_loopback_denied_resource(self):
        p = policy(); server = SimulatedCoAPServer(p, "sensor-01")
        try:
            adapter = CoAPAdapter(p, "sensor-01")
            with self.assertRaises(PermissionError):
                adapter.request(*server.address, "GET", "/v1/admin")
        finally:
            server.close()

    def test_coap_frame_has_confirmable_header(self):
        from coap_adapter import encode_request
        packet = encode_request("GET", "/v1/temperature")
        self.assertEqual(packet[0] >> 6, 1)
        self.assertEqual((packet[0] >> 4) & 3, 0)
        self.assertEqual(packet[1], 1)


if __name__ == "__main__":
    unittest.main()
