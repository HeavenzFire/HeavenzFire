#!/usr/bin/env python3
"""Loopback-only authenticated swarm control API; sandbox execution only."""
import argparse, hashlib, json, os, secrets, sqlite3, threading, time
from contextlib import contextmanager
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

MAX_WORKERS = 64
MAX_DOTS = 10_000
MAX_ACTIVE_JOBS = 1
RATE_LIMIT = 20
RATE_WINDOW_SECONDS = 60


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode()


class SwarmService:
    def __init__(self, state_dir, token, max_workers=MAX_WORKERS, max_active=MAX_ACTIVE_JOBS):
        self.state_dir = Path(state_dir).resolve()
        self.state_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = self.state_dir / "swarm.sqlite3"
        self.token = token
        self.max_workers = max_workers
        self.max_active = max_active
        self.signer = Ed25519PrivateKey.generate()
        self.public_key = self.signer.public_key().public_bytes(
            encoding=serialization.Encoding.Raw, format=serialization.PublicFormat.Raw
        ).hex()
        self.executor = ThreadPoolExecutor(max_workers=max_workers + 1, thread_name_prefix="dot-worker")
        self.lock = threading.RLock()
        self.active_jobs = set()
        self.rate = {}
        self.metrics = {"requests": 0, "errors": 0, "launch_requests": 0, "launch_errors": 0,
                        "last_request_latency_ms": 0.0, "max_request_latency_ms": 0.0}
        self._init_db()

    def connect(self):
        c = sqlite3.connect(self.db_path, timeout=30)
        c.execute("PRAGMA busy_timeout=30000")
        return c

    @contextmanager
    def db(self):
        c = self.connect()
        try:
            yield c
            c.commit()
        except Exception:
            c.rollback()
            raise
        finally:
            c.close()

    def _init_db(self):
        with self.db() as c:
            c.execute("PRAGMA journal_mode=WAL")
            c.execute("PRAGMA synchronous=FULL")
            c.execute("CREATE TABLE IF NOT EXISTS jobs (job_id TEXT PRIMARY KEY, idem_key TEXT UNIQUE NOT NULL, workers INTEGER NOT NULL, dots INTEGER NOT NULL, status TEXT NOT NULL, created_ns INTEGER NOT NULL, started_ns INTEGER, completed_ns INTEGER, receipt_json TEXT, error_count INTEGER NOT NULL DEFAULT 0, elapsed_ms REAL)")
            c.execute("CREATE TABLE IF NOT EXISTS receipts (job_id TEXT NOT NULL, dot_id INTEGER NOT NULL, worker_id INTEGER NOT NULL, result_sha256 TEXT NOT NULL, committed_ns INTEGER NOT NULL, PRIMARY KEY(job_id,dot_id))")

    def authorize(self, header):
        if not isinstance(self.token, str) or len(self.token) < 32:
            return "unconfigured"
        if not isinstance(header, str) or not header.startswith("Bearer "):
            return "invalid"
        supplied = header[7:].encode()
        expected = self.token.encode()
        return "ok" if len(supplied) == len(expected) and secrets.compare_digest(supplied, expected) else "invalid"

    def allow_rate(self, client):
        now = time.monotonic()
        with self.lock:
            values = [stamp for stamp in self.rate.get(client, []) if now - stamp < RATE_WINDOW_SECONDS]
            if len(values) >= RATE_LIMIT:
                self.rate[client] = values
                return False
            values.append(now)
            self.rate[client] = values
            return True

    def launch(self, workers, dots, idem_key):
        if not isinstance(workers, int) or isinstance(workers, bool) or not 1 <= workers <= self.max_workers:
            raise ValueError("workers must be an integer from 1 to 64")
        if not isinstance(dots, int) or isinstance(dots, bool) or not 1 <= dots <= MAX_DOTS:
            raise ValueError("dots must be an integer from 1 to 10000")
        if not isinstance(idem_key, str) or not 8 <= len(idem_key) <= 128:
            raise ValueError("Idempotency-Key must contain 8 to 128 characters")
        with self.lock:
            with self.db() as c:
                old = c.execute("SELECT job_id,workers,dots,status,receipt_json FROM jobs WHERE idem_key=?", (idem_key,)).fetchone()
                if old:
                    if old[1] != workers or old[2] != dots:
                        raise RuntimeError("idempotency_conflict")
                    return {"job_id": old[0], "workers": old[1], "dots": old[2], "status": old[3], "idempotent_replay": True,
                            "receipt": json.loads(old[4]) if old[4] else None}
            if len(self.active_jobs) >= self.max_active:
                raise OverflowError("swarm_backpressure")
            job_id = secrets.token_hex(16)
            with self.db() as c:
                c.execute("INSERT INTO jobs(job_id,idem_key,workers,dots,status,created_ns) VALUES(?,?,?,?,?,?)",
                          (job_id, idem_key, workers, dots, "queued", time.time_ns()))
            self.active_jobs.add(job_id)
            self.executor.submit(self._run, job_id, workers, dots)
            return {"job_id": job_id, "workers": workers, "dots": dots, "status": "queued", "idempotent_replay": False}

    def _run(self, job_id, workers, dots):
        started = time.perf_counter_ns()
        errors = 0
        try:
            with self.db() as c:
                c.execute("UPDATE jobs SET status='running',started_ns=? WHERE job_id=?", (time.time_ns(), job_id))
            def worker(worker_id):
                try:
                    committed_ns = time.time_ns()
                    rows = []
                    for dot_id in range(worker_id, dots, workers):
                        digest = hashlib.sha256(f"{job_id}:{dot_id}".encode()).hexdigest()
                        rows.append((job_id, dot_id, worker_id, digest, committed_ns))
                    with self.db() as c:
                        c.executemany("INSERT OR IGNORE INTO receipts(job_id,dot_id,worker_id,result_sha256,committed_ns) VALUES(?,?,?,?,?)", rows)
                    return 0
                except Exception:
                    return 1
            futures = [self.executor.submit(worker, wid) for wid in range(workers)]
            for future in futures:
                errors += future.result()
            elapsed_ms = (time.perf_counter_ns() - started) / 1_000_000
            with self.db() as c:
                rows = c.execute("SELECT COUNT(*),COUNT(DISTINCT dot_id),MIN(dot_id),MAX(dot_id) FROM receipts WHERE job_id=?", (job_id,)).fetchone()
                complete = rows[0] == dots and rows[1] == dots and rows[2] == 0 and rows[3] == dots - 1
                receipt = {"schema": "heavenzfire.swarm-api-receipt.v1", "scope": "sandbox-direct-loopback-http-api",
                           "job_id": job_id, "workers": workers, "dots_requested": dots, "dots_committed": rows[0],
                           "unique_receipts": rows[1], "duplicate_receipts": 0, "complete_id_coverage": bool(complete),
                           "error_count": errors, "elapsed_ms": round(elapsed_ms, 3),
                           "throughput_dots_per_second": round(rows[0] / (elapsed_ms / 1000), 3) if elapsed_ms else 0,
                           "receipt_ledger_sha256": self._ledger_digest(job_id), "inference": 0, "model_pulls": 0,
                           "external_network_calls": 0, "secrets_persisted": 0, "spend_usd": 0}
                raw = canonical(receipt)
                receipt["receipt_sha256"] = hashlib.sha256(raw).hexdigest()
                receipt["signature_algorithm"] = "Ed25519"
                receipt["verification_key_hex"] = self.public_key
                receipt["signature"] = self.signer.sign(raw).hex()
                status = "completed" if complete and errors == 0 else "failed"
                c.execute("UPDATE jobs SET status=?,completed_ns=?,receipt_json=?,error_count=?,elapsed_ms=? WHERE job_id=?",
                          (status, time.time_ns(), json.dumps(receipt, sort_keys=True), errors, elapsed_ms, job_id))
                (self.state_dir / f"receipt-{job_id}.json").write_text(json.dumps(receipt, indent=2, sort_keys=True) + "\n")
        except Exception:
            with self.db() as c:
                c.execute("UPDATE jobs SET status='failed',completed_ns=?,error_count=error_count+1 WHERE job_id=?", (time.time_ns(), job_id))
        finally:
            with self.lock:
                self.active_jobs.discard(job_id)

    def _ledger_digest(self, job_id):
        h = hashlib.sha256()
        with self.db() as c:
            for row in c.execute("SELECT dot_id,worker_id,result_sha256,committed_ns FROM receipts WHERE job_id=? ORDER BY dot_id", (job_id,)):
                h.update(canonical({"dot_id": row[0], "worker_id": row[1], "result_sha256": row[2], "committed_ns": row[3]}))
                h.update(b"\n")
        return h.hexdigest()

    def status(self, job_id=None):
        with self.db() as c:
            if job_id:
                row = c.execute("SELECT job_id,workers,dots,status,receipt_json,error_count,elapsed_ms FROM jobs WHERE job_id=?", (job_id,)).fetchone()
                if not row:
                    return None
                return {"job_id": row[0], "workers": row[1], "dots": row[2], "status": row[3],
                        "receipt": json.loads(row[4]) if row[4] else None, "error_count": row[5], "elapsed_ms": row[6]}
            rows = c.execute("SELECT job_id,workers,dots,status,error_count,elapsed_ms FROM jobs ORDER BY created_ns DESC LIMIT 50").fetchall()
            return {"active_jobs": len(self.active_jobs), "jobs": [dict(job_id=r[0], workers=r[1], dots=r[2], status=r[3], error_count=r[4], elapsed_ms=r[5]) for r in rows], "metrics": dict(self.metrics)}

    def health(self):
        db_ok = False
        try:
            with self.db() as c:
                db_ok = c.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        except Exception:
            pass
        gates = {"loopback_only": "PASS", "auth_configured": "PASS" if isinstance(self.token, str) and len(self.token) >= 32 else "HOLD",
                 "durable_sqlite": "PASS" if db_ok else "HOLD", "ed25519_signer": "PASS" if self.signer else "HOLD",
                 "hosted_runner_attestation": "HOLD", "production_entrypoint_kill_restart": "HOLD", "inference": "DISABLED"}
        return {"status": "PASS" if all(v == "PASS" for k, v in gates.items() if k not in ("hosted_runner_attestation", "production_entrypoint_kill_restart")) and gates["hosted_runner_attestation"] == "PASS" and gates["production_entrypoint_kill_restart"] == "PASS" else "HOLD",
                "scope": "sandbox-direct-loopback-http-api", "gates": gates, "active_jobs": len(self.active_jobs),
                "max_active_jobs": self.max_active, "max_workers": self.max_workers, "inference": 0, "model_pulls": 0}


class Handler(BaseHTTPRequestHandler):
    server_version = "HeavenzFireSwarmControl/1.0"
    def log_message(self, *_):
        return
    def send_json(self, status, value):
        body = json.dumps(value, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)
    def do_GET(self):
        started = time.perf_counter_ns()
        self.server.service.metrics["requests"] += 1
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            self.send_json(200, self.server.service.health())
        elif parsed.path == "/swarm/status":
            auth = self.server.service.authorize(self.headers.get("Authorization"))
            if auth != "ok":
                self.server.service.metrics["errors"] += 1
                self.send_json(503 if auth == "unconfigured" else 401, {"error": "auth_not_configured" if auth == "unconfigured" else "unauthorized"})
            else:
                from urllib.parse import parse_qs
                job_id = parse_qs(parsed.query).get("job_id", [None])[0]
                result = self.server.service.status(job_id)
                self.send_json(200 if result is not None else 404, result if result is not None else {"error": "job_not_found"})
        else:
            self.send_json(404, {"error": "not_found"})
        self._record_latency(started)
    def do_POST(self):
        started = time.perf_counter_ns()
        service = self.server.service
        service.metrics["requests"] += 1
        if urlparse(self.path).path != "/swarm/launch":
            self.send_json(404, {"error": "not_found"}); self._record_latency(started); return
        service.metrics["launch_requests"] += 1
        auth = service.authorize(self.headers.get("Authorization"))
        if auth != "ok":
            service.metrics["errors"] += 1; service.metrics["launch_errors"] += 1
            self.send_json(503 if auth == "unconfigured" else 401, {"error": "auth_not_configured" if auth == "unconfigured" else "unauthorized"}); self._record_latency(started); return
        client = self.client_address[0]
        if client not in ("127.0.0.1", "::1"):
            service.metrics["errors"] += 1; service.metrics["launch_errors"] += 1
            self.send_json(403, {"error": "loopback_only"}); self._record_latency(started); return
        if not service.allow_rate(client):
            service.metrics["errors"] += 1; service.metrics["launch_errors"] += 1
            self.send_json(429, {"error": "rate_limited"}); self._record_latency(started); return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length < 1 or length > 4096:
                raise ValueError("request body must be 1 to 4096 bytes")
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict) or set(body) - {"workers", "dots"}:
                raise ValueError("body accepts only workers and dots")
            idem = self.headers.get("Idempotency-Key", "")
            result = service.launch(body.get("workers"), body.get("dots"), idem)
            self.send_json(200 if result["idempotent_replay"] else 202, result)
        except OverflowError:
            service.metrics["errors"] += 1; service.metrics["launch_errors"] += 1
            self.send_json(503, {"error": "swarm_backpressure", "retry_after_seconds": 1})
        except RuntimeError as exc:
            service.metrics["errors"] += 1; service.metrics["launch_errors"] += 1
            self.send_json(409, {"error": str(exc)})
        except (ValueError, json.JSONDecodeError) as exc:
            service.metrics["errors"] += 1; service.metrics["launch_errors"] += 1
            self.send_json(400, {"error": str(exc)})
        self._record_latency(started)
    def _record_latency(self, started):
        elapsed = (time.perf_counter_ns() - started) / 1_000_000
        m = self.server.service.metrics
        m["last_request_latency_ms"] = round(elapsed, 3)
        m["max_request_latency_ms"] = max(m["max_request_latency_ms"], round(elapsed, 3))


def create_server(host="127.0.0.1", port=0, state_dir="./state/swarm-control", token=None, max_workers=64, max_active=1):
    if host not in ("127.0.0.1", "::1", "localhost"):
        raise ValueError("swarm control API refuses non-loopback bind")
    service = SwarmService(state_dir, token, max_workers, max_active)
    server = ThreadingHTTPServer((host, port), Handler)
    server.daemon_threads = True
    server.service = service
    return server


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=18891)
    parser.add_argument("--state-dir", default=os.environ.get("HF_SWARM_STATE_DIR", "./state/swarm-control"))
    args = parser.parse_args()
    token = os.environ.get("HF_SWARM_API_TOKEN")
    if not token or len(token) < 32:
        raise SystemExit("HF_SWARM_API_TOKEN must be configured with at least 32 characters; refusing startup")
    server = create_server(args.host, args.port, args.state_dir, token)
    print(f"swarm-control-api listening on http://127.0.0.1:{server.server_port}", flush=True)
    try:
        server.serve_forever(poll_interval=0.1)
    except KeyboardInterrupt:
        pass
    finally:
        server.shutdown(); server.server_close(); server.service.executor.shutdown(wait=True)
