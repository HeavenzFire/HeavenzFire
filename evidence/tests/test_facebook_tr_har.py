import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from evidence.facebook_tr_har import process_har, redact_har


class FacebookTrHarTests(unittest.TestCase):
    def sample(self):
        return {"log":{"version":"1.2","creator":{"name":"Chromium","version":"test"},
            "pages":[{"id":"page_1","title":"private page","startedDateTime":"2026-12-16T00:00:00Z"}],
            "entries":[
                {"startedDateTime":"2026-12-16T00:00:01Z","time":12,
                 "request":{"method":"GET","url":"https://www.facebook.com/tr/?id=123&ev=PageView&dl=https%3A%2F%2Fexample.com%2Fprivate",
                    "headers":[{"name":"Authorization","value":"Bearer secret"},{"name":"Accept","value":"*/*"}],
                    "cookies":[{"name":"c_user","value":"secret-cookie"}],
                    "queryString":[{"name":"id","value":"123"},{"name":"ev","value":"PageView"}],
                    "postData":{"text":"private-body"},"headersSize":100,"bodySize":0},
                 "response":{"status":204,"statusText":"No Content","headers":[{"name":"Set-Cookie","value":"secret=set"}],
                    "cookies":[{"name":"session","value":"secret"}],
                    "content":{"size":0,"mimeType":"text/plain","text":"private-response"},
                    "redirectURL":"https://evil.example/private?token=secret","headersSize":80,"bodySize":0},
                 "timings":{"send":1,"wait":10,"receive":1},"serverIPAddress":"203.0.113.1",
                 "_initiator":{"url":"https://private.example/path?token=secret"}},
                {"request":{"method":"GET","url":"https://example.org/ordinary?token=private"},
                 "response":{"status":200,"content":{"text":"unrelated"}}}
            ]}}

    def test_redactor_keeps_only_tr_entries_and_removes_secrets(self):
        redacted, manifest = redact_har(self.sample())
        self.assertEqual(len(redacted["log"]["entries"]), 1)
        entry = redacted["log"]["entries"][0]
        self.assertIn("id=REDACTED", entry["request"]["url"])
        self.assertEqual(entry["request"]["cookies"], [])
        self.assertEqual(entry["response"]["cookies"], [])
        self.assertNotIn("postData", entry["request"])
        self.assertNotIn("text", entry["response"]["content"])
        self.assertEqual(entry["request"]["headers"][0]["value"], "REDACTED")
        self.assertEqual(entry["request"]["headers"][1]["value"], "*/*")
        self.assertEqual(manifest["observed_tr_request_count"], 1)
        serialized = json.dumps(redacted)
        for secret in ("secret-cookie", "private-body", "private-response", "203.0.113.1", "private.example", "evil.example", "token=secret"):
            self.assertNotIn(secret, serialized)

    def test_zero_match_is_not_claimed_as_zero_telemetry(self):
        doc = {"log":{"entries":[{"request":{"url":"https://example.org/pixel"},"response":{"status":204}}]}}
        redacted, manifest = redact_har(doc)
        self.assertEqual(redacted["log"]["entries"], [])
        self.assertIn("does not prove absence", manifest["interpretation"])

    def test_process_writes_hash_manifest_without_mutating_raw_input(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            raw = root / "raw.har"
            out = root / "redacted.har"
            manifest_path = root / "manifest.json"
            original = json.dumps(self.sample()).encode()
            raw.write_bytes(original)
            manifest = process_har(raw, out, manifest_path)
            self.assertEqual(raw.read_bytes(), original)
            self.assertEqual(manifest["raw_har_sha256"], hashlib.sha256(original).hexdigest())
            self.assertEqual(manifest["redacted_har_sha256"], hashlib.sha256(out.read_bytes()).hexdigest())
            self.assertEqual(json.loads(manifest_path.read_text())["observed_tr_request_count"], 1)


if __name__ == "__main__":
    unittest.main()
