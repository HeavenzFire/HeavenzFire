import json, tempfile, threading, unittest, urllib.request, urllib.error
from server import create_server

class ApiTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.token = "T" * 48
        self.server = create_server(port=0, state_dir=self.tmp.name, token=self.token)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True); self.thread.start()
        self.base = f"http://127.0.0.1:{self.server.server_port}"
    def tearDown(self):
        self.server.shutdown(); self.server.server_close(); self.server.service.executor.shutdown(wait=True); self.tmp.cleanup()
    def request(self, method, path, body=None, token=None, idem=None):
        data = json.dumps(body).encode() if body is not None else None
        headers = {}
        if token is not None: headers["Authorization"] = "Bearer " + token
        if idem is not None: headers["Idempotency-Key"] = idem
        if data is not None: headers["Content-Type"] = "application/json"
        req = urllib.request.Request(self.base + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=20) as response: return response.status, json.loads(response.read())
        except urllib.error.HTTPError as exc: return exc.code, json.loads(exc.read())
    def wait(self, job_id):
        import time
        for _ in range(300):
            status, result = self.request("GET", "/swarm/status?job_id=" + job_id, token=self.token)
            if result["status"] in ("completed", "failed"): return result
            time.sleep(.02)
        self.fail("job did not finish")
    def test_auth_fails_closed(self):
        self.assertEqual(self.request("POST", "/swarm/launch", {"workers": 2, "dots": 4}, token=None, idem="no-auth-0001")[0], 401)
        self.assertEqual(self.request("POST", "/swarm/launch", {"workers": 2, "dots": 4}, token="bad", idem="bad-auth-001")[0], 401)
    def test_missing_auth_configuration_fails_closed(self):
        self.server.service.token = None
        status, body = self.request("POST", "/swarm/launch", {"workers": 1, "dots": 1}, token=None, idem="missing-token")
        self.assertEqual(status, 503); self.assertEqual(body["error"], "auth_not_configured")
    def test_loopback_and_health_hold_gates(self):
        status, health = self.request("GET", "/health")
        self.assertEqual(status, 200); self.assertEqual(health["status"], "HOLD")
        self.assertEqual(health["gates"]["hosted_runner_attestation"], "HOLD")
        self.assertEqual(health["gates"]["production_entrypoint_kill_restart"], "HOLD")
        self.assertEqual(health["gates"]["inference"], "DISABLED")
    def test_launch_idempotency_and_signed_exactly_once_receipt(self):
        status, first = self.request("POST", "/swarm/launch", {"workers": 64, "dots": 10000}, token=self.token, idem="api-soak-10000-01")
        self.assertEqual(status, 202)
        status2, replay = self.request("POST", "/swarm/launch", {"workers": 64, "dots": 10000}, token=self.token, idem="api-soak-10000-01")
        self.assertEqual(status2, 200, replay); self.assertEqual(replay["job_id"], first["job_id"]); self.assertTrue(replay["idempotent_replay"])
        final = self.wait(first["job_id"]); self.assertEqual(final["status"], "completed")
        receipt = final["receipt"]
        self.assertEqual(receipt["dots_requested"], 10000); self.assertEqual(receipt["dots_committed"], 10000)
        self.assertEqual(receipt["unique_receipts"], 10000); self.assertEqual(receipt["duplicate_receipts"], 0)
        self.assertTrue(receipt["complete_id_coverage"]); self.assertEqual(receipt["error_count"], 0)
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
        from server import canonical
        unsigned = {k:v for k,v in receipt.items() if k not in ("receipt_sha256", "signature_algorithm", "verification_key_hex", "signature")}
        raw = canonical(unsigned)
        import hashlib
        self.assertEqual(hashlib.sha256(raw).hexdigest(), receipt["receipt_sha256"])
        Ed25519PublicKey.from_public_bytes(bytes.fromhex(receipt["verification_key_hex"])).verify(bytes.fromhex(receipt["signature"]), raw)
        status3, conflict = self.request("POST", "/swarm/launch", {"workers": 63, "dots": 10000}, token=self.token, idem="api-soak-10000-01")
        self.assertEqual(status3, 409); self.assertEqual(conflict["error"], "idempotency_conflict")
        self.assertEqual(receipt["inference"], 0); self.assertEqual(receipt["model_pulls"], 0)
    def test_validation_and_rate_limit(self):
        self.assertEqual(self.request("POST", "/swarm/launch", {"workers": 65, "dots": 10}, token=self.token, idem="invalid-workers")[0], 400)
        svc = self.server.service
        svc.active_jobs.add("synthetic-backpressure-test")
        self.assertEqual(self.request("POST", "/swarm/launch", {"workers": 1, "dots": 10}, token=self.token, idem="backpressure-01")[0], 503)
        svc.active_jobs.clear()
        svc.rate["127.0.0.1"] = [__import__("time").monotonic()] * 20
        self.assertEqual(self.request("POST", "/swarm/launch", {"workers": 1, "dots": 10}, token=self.token, idem="rate-limited")[0], 429)

if __name__ == "__main__": unittest.main(verbosity=2)
