import unittest

from heavenzfire_iot_bridges import (
    BridgeConfig, BridgeState, CommissioningGrant, InMemoryPublisher,
    LoRaAdapter, MatterAdapter, MQTTCoAPPublisher, ThreadAdapter,
    ZWaveAdapter, ZigbeeAdapter,
)


class FailingPublisher:
    def __init__(self):
        self.fail = True
        self.events = []

    def publish(self, event):
        if self.fail:
            raise OSError("offline")
        self.events.append(event)


class FakeMQTT:
    def __init__(self):
        self.calls = []

    def publish(self, topic, body, qos):
        self.calls.append((topic, body, qos))


class FakeCoAP:
    def __init__(self):
        self.calls = []

    def post(self, uri, body):
        self.calls.append((uri, body))


class BridgeTests(unittest.TestCase):
    def make(self, cls=ThreadAdapter, **kwargs):
        cfg = BridgeConfig("bridge-zdh-01", frozenset({"zdh-sensor-01"}), **kwargs)
        sink = InMemoryPublisher()
        return cls(cfg, sink), sink

    def test_protocol_adapters_share_normalized_contract(self):
        for cls in (ThreadAdapter, MatterAdapter, ZigbeeAdapter, ZWaveAdapter, LoRaAdapter):
            with self.subTest(protocol=cls.protocol):
                bridge, sink = self.make(cls)
                bridge.set_online(True)
                event = bridge.ingest("zdh-sensor-01", "telemetry", {"temp_c": 21})
                self.assertEqual(event.protocol, cls.protocol)
                self.assertEqual(sink.events, [event])

    def test_unauthorized_device_is_rejected(self):
        bridge, _ = self.make()
        with self.assertRaises(PermissionError):
            bridge.ingest("unknown-device", "telemetry", {})

    def test_commissioning_requires_owner_and_physical_presence(self):
        bridge, _ = self.make()
        bad = CommissioningGrant("zdh-sensor-01", True, False, 9999999999, "proof")
        with self.assertRaises(PermissionError):
            bridge.commission(bad, now=1)
        good = CommissioningGrant("zdh-sensor-01", True, True, 9999999999, "local-approval")
        bridge.commission(good, now=1)

    def test_expired_and_unapproved_commissioning_rejected(self):
        bridge, _ = self.make()
        grant = CommissioningGrant("zdh-sensor-01", True, True, 10, "proof")
        with self.assertRaises(PermissionError):
            bridge.commission(grant, now=11)

    def test_offline_queue_flushes_in_order(self):
        bridge, sink = self.make()
        first = bridge.ingest("zdh-sensor-01", "a", {}, observed_at=1)
        second = bridge.ingest("zdh-sensor-01", "b", {}, observed_at=2)
        self.assertEqual(bridge.queued_count, 2)
        bridge.set_online(True)
        self.assertEqual([e.event_id for e in sink.events], [first.event_id, second.event_id])
        self.assertEqual(bridge.queued_count, 0)

    def test_transport_failure_queues_and_retries(self):
        publisher = FailingPublisher()
        bridge = ThreadAdapter(BridgeConfig("b", frozenset({"d"})), publisher)
        bridge.set_online(True)
        bridge.ingest("d", "state", {"on": False})
        self.assertEqual(bridge.state, BridgeState.OFFLINE)
        self.assertEqual(bridge.queued_count, 1)
        publisher.fail = False
        bridge.set_online(True)
        self.assertEqual(len(publisher.events), 1)

    def test_queue_is_bounded(self):
        bridge, _ = self.make(max_queue=2)
        for n in range(3):
            bridge.ingest("zdh-sensor-01", "sample", {"n": n}, observed_at=n)
        self.assertEqual(bridge.queued_count, 2)

    def test_expired_events_are_dropped(self):
        bridge, sink = self.make(event_ttl_seconds=2)
        bridge.ingest("zdh-sensor-01", "sample", {}, observed_at=1)
        # Keep the adapter offline until flush so reconnect does not pre-flush it.
        bridge.state = BridgeState.ONLINE
        self.assertEqual(bridge.flush(now=9999999999), 0)
        self.assertEqual(sink.events, [])

    def test_identical_event_is_deduplicated(self):
        bridge, sink = self.make()
        bridge.set_online(True)
        first = bridge.ingest("zdh-sensor-01", "telemetry", {"temp_c": 21}, observed_at=7)
        second = bridge.ingest("zdh-sensor-01", "telemetry", {"temp_c": 21}, observed_at=7)
        self.assertEqual(first.event_id, second.event_id)
        self.assertEqual(len(sink.events), 1)

    def test_mqtt_and_coap_are_explicitly_configured(self):
        with self.assertRaises(ValueError):
            MQTTCoAPPublisher()
        mqtt, coap = FakeMQTT(), FakeCoAP()
        bridge = ThreadAdapter(BridgeConfig("b", frozenset({"d"})),
                               MQTTCoAPPublisher(mqtt_client=mqtt, coap_client=coap,
                                                  coap_uri="coap://127.0.0.1/events"))
        bridge.set_online(True)
        bridge.ingest("d", "telemetry", {"v": 1})
        self.assertEqual(len(mqtt.calls), 1)
        self.assertEqual(mqtt.calls[0][2], 1)
        self.assertEqual(len(coap.calls), 1)

    def test_remote_commissioning_is_rejected(self):
        bridge, _ = self.make(allow_remote_commissioning=True)
        grant = CommissioningGrant("zdh-sensor-01", True, True, 9999999999, "proof")
        with self.assertRaises(PermissionError):
            bridge.commission(grant, now=1)


if __name__ == "__main__":
    unittest.main()
