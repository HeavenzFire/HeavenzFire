import unittest
from gatekeeper import evaluate_request

class GatekeeperTests(unittest.TestCase):
    def test_same_origin_allowed(self):
        result = evaluate_request("https://site.example/app.js", "https://site.example")
        self.assertTrue(result.allowed)
        self.assertEqual(result.reason, "same-origin")

    def test_explicit_origin_allowed(self):
        result = evaluate_request("https://static.example/app.js", "https://site.example",
                                  ["https://static.example"])
        self.assertTrue(result.allowed)

    def test_unlisted_origin_denied(self):
        result = evaluate_request("https://unknown.example/x.js", "https://site.example")
        self.assertFalse(result.allowed)
        self.assertEqual(result.reason, "origin-not-explicitly-approved")

    def test_known_tracker_denied_even_if_approved(self):
        result = evaluate_request("https://www.google-analytics.com/g/collect",
                                  "https://site.example",
                                  ["https://www.google-analytics.com"])
        self.assertFalse(result.allowed)
        self.assertEqual(result.reason, "known-tracker-or-collection-endpoint")

    def test_pixel_and_beacon_paths_denied(self):
        for path in ("/pixel.gif", "/api/beacon", "/telemetry/submit"):
            with self.subTest(path=path):
                self.assertFalse(evaluate_request("https://site.example" + path,
                                                  "https://site.example").allowed)

    def test_malformed_and_non_http_urls_fail_closed(self):
        for url in ("javascript:alert(1)", "data:text/plain,x", "https://", "https://u:p@host.test"):
            with self.subTest(url=url):
                self.assertFalse(evaluate_request(url, "https://site.example").allowed)

    def test_origin_normalization_handles_default_ports(self):
        result = evaluate_request("https://site.example:443/app.js", "https://site.example/")
        self.assertTrue(result.allowed)

    def test_unapproved_origin_does_not_become_allowed_by_path(self):
        result = evaluate_request("https://cdn.example/lib.js", "https://site.example")
        self.assertFalse(result.allowed)

if __name__ == "__main__":
    unittest.main()
