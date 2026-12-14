"""Tests for measured, loopback-only runtime discovery."""
from __future__ import annotations

import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from capability_independence.models import ModelRouter
from capability_independence.runtime import (
    RuntimeEndpoint,
    discover_local_backends,
    probe_loopback,
    runtime_snapshot,
)


class _Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path == "/api/tags":
            body = {"models": [{"name": "qwen2.5:0.5b"}]}
            status = 200
        elif self.path == "/v1/models":
            body = {"data": [{"id": "tiny-local-model"}]}
            status = 200
        elif self.path == "/health":
            body, status = {"ok": True}, 200
        elif self.path == "/redirect":
            self.send_response(302)
            self.send_header("Location", "http://example.com/")
            self.end_headers()
            return
        elif self.path == "/large":
            body, status = {"padding": "x" * 70_000}, 200
        else:
            body, status = {"error": "unavailable"}, 503
        raw = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def log_message(self, *_: object) -> None:
        pass


class RuntimeDiscoveryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def test_live_loopback_health_is_measured(self) -> None:
        result = probe_loopback(self.base + "/health")
        self.assertTrue(result["available"])
        self.assertEqual(result["status"], 200)
        self.assertEqual(result["data"], {"ok": True})
        self.assertGreaterEqual(result["latency_ms"], 0)

    def test_unavailable_http_status_is_not_marked_healthy(self) -> None:
        result = probe_loopback(self.base + "/missing")
        self.assertFalse(result["available"])
        self.assertEqual(result["status"], 503)

    def test_redirect_is_not_followed_to_external_host(self) -> None:
        result = probe_loopback(self.base + "/redirect")
        self.assertFalse(result["available"])
        self.assertEqual(result["status"], 302)

    def test_response_size_is_bounded(self) -> None:
        result = probe_loopback(self.base + "/large")
        self.assertFalse(result["available"])
        self.assertEqual(result["error"], "response_exceeds_64k_limit")

    def test_non_loopback_and_https_endpoints_are_rejected(self) -> None:
        for url in ("https://127.0.0.1:443/health",
                    "http://example.com:80/health",
                    "http://192.0.2.1:80/health"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                probe_loopback(url)

    def test_snapshot_counts_only_measured_healthy_services(self) -> None:
        snapshot = runtime_snapshot([
            RuntimeEndpoint("healthy", self.base + "/health", frozenset({"status"})),
            RuntimeEndpoint("down", self.base + "/missing"),
        ])
        self.assertEqual(snapshot["healthy_count"], 1)
        self.assertEqual(snapshot["unavailable_count"], 1)
        self.assertEqual([x["name"] for x in snapshot["services"]], ["down", "healthy"])

    def test_backend_inventory_requires_live_local_model_ids(self) -> None:
        backends = discover_local_backends(
            self.base + "/api/tags", self.base + "/v1/models"
        )
        self.assertEqual([item.name for item in backends], [
            "llamacpp/tiny-local-model", "ollama/qwen2.5:0.5b"
        ])
        self.assertTrue(all(item.available and item.local for item in backends))
        selected = ModelRouter(backends).route(frozenset({"chat"}))
        self.assertTrue(selected.local)

    def test_unavailable_inventories_produce_no_model_routes(self) -> None:
        backends = discover_local_backends(
            self.base + "/missing", self.base + "/also-missing"
        )
        self.assertEqual(backends, ())
        with self.assertRaises(LookupError):
            ModelRouter(backends).route(frozenset({"chat"}))


if __name__ == "__main__":
    unittest.main()
