import json, tempfile, unittest
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mqtt_runtime import Watcher, topic_allowed, packet, _remaining

class PolicyTests(unittest.TestCase):
    def test_device_namespace_exact(self):
        self.assertTrue(topic_allowed("hf/sensor-1/telemetry/temp", ["hf/sensor-1/telemetry/#"]))
        self.assertFalse(topic_allowed("hf/sensor-2/telemetry/temp", ["hf/sensor-1/telemetry/#"]))
    def test_exact_grant(self):
        self.assertTrue(topic_allowed("hf/shared/status", ["hf/shared/status"]))
        self.assertFalse(topic_allowed("hf/shared/status/other", ["hf/shared/status"]))
    def test_no_broad_wildcard(self):
        self.assertFalse(topic_allowed("anything", ["#"]))
    def test_remaining_length_roundtrip(self):
        from mqtt_runtime import _encode_remaining
        for n in (0, 1, 127, 128, 321, 16384):
            self.assertEqual(_remaining(_encode_remaining(n), 0), (n, len(_encode_remaining(n))))
    def test_packet_header(self):
        self.assertEqual(packet(3, b"x")[0], 0x30)
    def test_watcher_hash_chain_and_no_payload(self):
        with tempfile.TemporaryDirectory() as d:
            p = str(Path(d)/"events.jsonl"); w = Watcher(p)
            w.emit("publish_allowed", "sensor-1", "hf/sensor-1/telemetry")
            record = json.loads(Path(p).read_text())
            self.assertEqual(record["prev"], "0"*64)
            self.assertNotIn("payload", record)
            self.assertEqual(len(record["hash"]), 64)
    def test_watcher_detects_corrupt_record(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)/"events.jsonl"; p.write_text('{"broken":true}\n')
            with self.assertRaises(RuntimeError): Watcher(str(p))

if __name__ == "__main__": unittest.main()
