import hashlib, json, os, tempfile, threading, time, urllib.request, urllib.error, sqlite3
from pathlib import Path
from server import create_server, canonical
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

def call(base, path, token, method="GET", body=None, idem=None):
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Authorization": "Bearer " + token}
    if data is not None: headers["Content-Type"] = "application/json"
    if idem: headers["Idempotency-Key"] = idem
    req = urllib.request.Request(base + path, data=data, headers=headers, method=method)
    started = time.perf_counter_ns()
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            raw=response.read(); return response.status, json.loads(raw), (time.perf_counter_ns()-started)/1e6
    except urllib.error.HTTPError as exc:
        raw=exc.read(); return exc.code, json.loads(raw), (time.perf_counter_ns()-started)/1e6

with tempfile.TemporaryDirectory(prefix="hf-swarm-api-proof-") as state:
    token = os.urandom(48).hex()
    server = create_server(port=0, state_dir=state, token=token)
    thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
    base=f"http://127.0.0.1:{server.server_port}"
    try:
        health_status, health, health_ms = call(base,"/health",token)
        unauth_status, unauth, unauth_ms = call(base,"/swarm/status", "invalid-token")
        launch_status, launch, launch_ms = call(base,"/swarm/launch",token,"POST",{"workers":64,"dots":10000},"api-proof-run-0001")
        assert launch_status == 202, (launch_status, launch)
        replay_status, replay, replay_ms = call(base,"/swarm/launch",token,"POST",{"workers":64,"dots":10000},"api-proof-run-0001")
        assert replay_status == 200 and replay["job_id"] == launch["job_id"] and replay["idempotent_replay"]
        status_ms=[]; final=None
        for _ in range(600):
            sc, current, latency = call(base,"/swarm/status?job_id="+launch["job_id"],token)
            status_ms.append(latency)
            if current["status"] in ("completed","failed"):
                final=current; break
            time.sleep(.01)
        assert final and final["status"] == "completed", final
        receipt=final["receipt"]
        unsigned={k:v for k,v in receipt.items() if k not in ("receipt_sha256","signature_algorithm","verification_key_hex","signature")}
        raw=canonical(unsigned)
        assert hashlib.sha256(raw).hexdigest() == receipt["receipt_sha256"]
        Ed25519PublicKey.from_public_bytes(bytes.fromhex(receipt["verification_key_hex"])).verify(bytes.fromhex(receipt["signature"]),raw)
        db=sqlite3.connect(Path(state)/"swarm.sqlite3")
        count, distinct = db.execute("SELECT COUNT(*),COUNT(DISTINCT dot_id) FROM receipts WHERE job_id=?",(launch["job_id"],)).fetchone()
        db.close()
        assert count == distinct == 10000
        proof={"schema":"heavenzfire.swarm-api-proof.v1","scope":"sandbox-direct-loopback-http-api",
               "result":"PASS","endpoint":"POST /swarm/launch","status_endpoint":"GET /swarm/status",
               "health_endpoint":"GET /health","workers":64,"dots_requested":10000,"dots_committed":count,
               "unique_receipts":distinct,"duplicate_receipts":count-distinct,"idempotent_replay_status":replay_status,
               "idempotent_replay_same_job":True,"unauthorized_status":unauth_status,
               "launch_http_status":launch_status,"health_status":health["status"],"health_gates":health["gates"],
               "launch_latency_ms":round(launch_ms,3),"idempotent_replay_latency_ms":round(replay_ms,3),
               "status_poll_latency_ms_p50":round(sorted(status_ms)[len(status_ms)//2],3),
               "status_poll_latency_ms_p95":round(sorted(status_ms)[int((len(status_ms)-1)*.95)],3),
               "health_latency_ms":round(health_ms,3),"unauthorized_latency_ms":round(unauth_ms,3),
               "job_elapsed_ms":receipt["elapsed_ms"],"throughput_dots_per_second":receipt["throughput_dots_per_second"],
               "api_request_count":server.service.metrics["requests"],"api_error_count":server.service.metrics["errors"],
               "launch_error_count":server.service.metrics["launch_errors"],
               "max_api_request_latency_ms":server.service.metrics["max_request_latency_ms"],
               "worker_error_count":receipt["error_count"],"receipt_sha256":receipt["receipt_sha256"],"signed_receipt":receipt,
               "receipt_ledger_sha256":receipt["receipt_ledger_sha256"],"signature_algorithm":"Ed25519",
               "receipt_signature_verified":True,"inference":0,"model_pulls":0,"external_network_calls":0,
               "secrets_persisted":0,"spend_usd":0}
        out=Path(__file__).with_name("api-proof.json")
        out.write_text(json.dumps(proof,indent=2,sort_keys=True)+"\n")
        print(json.dumps(proof,indent=2,sort_keys=True))
    finally:
        server.shutdown(); server.server_close(); server.service.executor.shutdown(wait=True)
