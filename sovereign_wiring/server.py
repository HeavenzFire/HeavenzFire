"""Local-only UnifiedField control plane; stdlib-only reference implementation."""
from __future__ import annotations
import base64, hashlib, hmac, json, os, secrets, sqlite3, threading, time, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlparse

HOST = "127.0.0.1"
PORT = 8765
MAX_BODY = 1_048_576
TIERS = ("quantum", "nano", "micro", "cell", "macro")


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()


class EventLedger:
    """Append-only JSONL hash chain; HMAC signatures bind records to Zach's local key."""
    def __init__(self, path, key):
        if len(key) < 32:
            raise ValueError("HF_LEDGER_HMAC_KEY must contain at least 32 bytes")
        self.path, self.key = Path(path), key
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()
        self.verify()

    def _records(self):
        if not self.path.exists():
            return []
        rows = []
        for line in self.path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                rows.append(json.loads(line))
        return rows

    def verify(self):
        previous = "0" * 64
        for seq, row in enumerate(self._records(), 1):
            body = {"sequence": seq, "previous_hash": previous, "event": row["event"]}
            digest = hashlib.sha256(canonical(body)).hexdigest()
            signature = hmac.new(self.key, digest.encode(), hashlib.sha256).hexdigest()
            if row.get("sequence") != seq or row.get("previous_hash") != previous:
                raise ValueError("ledger sequence/link integrity failure")
            if not hmac.compare_digest(row.get("record_hash", ""), digest):
                raise ValueError("ledger hash integrity failure")
            if not hmac.compare_digest(row.get("signature", ""), signature):
                raise ValueError("ledger signature integrity failure")
            previous = digest
        return {"valid": True, "records": len(self._records()), "head": previous}

    def append(self, event):
        if not isinstance(event, dict) or event.get("schema") != "heavenzfire.event.v1":
            raise ValueError("event must use schema heavenzfire.event.v1")
        encoded = canonical(event)
        if len(encoded) > MAX_BODY:
            raise ValueError("event too large")
        with self.lock:
            status = self.verify()
            body = {"sequence": status["records"] + 1, "previous_hash": status["head"], "event": event}
            digest = hashlib.sha256(canonical(body)).hexdigest()
            row = {**body, "record_hash": digest,
                   "signature": hmac.new(self.key, digest.encode(), hashlib.sha256).hexdigest()}
            with self.path.open("a", encoding="utf-8") as stream:
                stream.write(json.dumps(row, sort_keys=True, separators=(",", ":")) + "\n")
                stream.flush()
                os.fsync(stream.fileno())
            return row


class FractalRouter:
    """Scale-invariant policy metadata; execution remains capability-gated by each adapter."""
    def route(self, task):
        tier = task.get("tier", "cell")
        if tier not in TIERS:
            raise ValueError("tier must be one of " + ", ".join(TIERS))
        capabilities = task.get("capabilities", [])
        if not isinstance(capabilities, list) or any(not isinstance(x, str) for x in capabilities):
            raise ValueError("capabilities must be a list of strings")
        return {"tier": tier, "parent_tier": TIERS[min(TIERS.index(tier)+1, 4)],
                "child_tier": TIERS[max(TIERS.index(tier)-1, 0)],
                "capabilities": sorted(set(capabilities)),
                "policy": "inherit-deny-by-default", "execution": "not-dispatched"}


class GitHubPoller:
    """GitHub Contents API adapter. All reads/writes are pinned to a non-main branch."""
    def __init__(self, repo, branch, token, signing_key, api="https://api.github.com",
                 state_path="./state/github-poller.sqlite3"):
        if not repo or "/" not in repo or repo.count("/") != 1 or not branch or branch in ("main", "master"):
            raise ValueError("poller requires owner/repo and an explicit non-main branch")
        self.repo, self.branch, self.token, self.key, self.api = repo, branch, token, signing_key, api.rstrip("/")
        self.state_path = Path(state_path)
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(self.state_path, timeout=10)
        self.db.execute("CREATE TABLE IF NOT EXISTS processed_blobs (sha TEXT PRIMARY KEY, acknowledged_at REAL NOT NULL)")
        self.db.commit()
        self.lock = threading.Lock()

    def acknowledge(self, blob_sha):
        """Persist completion only after the caller has anchored the event in the local ledger."""
        if not isinstance(blob_sha, str) or not blob_sha:
            raise ValueError("blob_sha must be non-empty")
        with self.lock, self.db:
            self.db.execute("INSERT OR IGNORE INTO processed_blobs(sha, acknowledged_at) VALUES(?, ?)",
                            (blob_sha, time.time()))

    def _request(self, method, path, payload=None):
        url = self.api + path
        data = canonical(payload) if payload is not None else None
        headers = {"Accept":"application/vnd.github+json", "X-GitHub-Api-Version":"2022-11-28",
                   "User-Agent":"HeavenzFire-Sovereign-Poller"}
        if self.token: headers["Authorization"] = "Bearer " + self.token
        if data is not None: headers["Content-Type"] = "application/json"
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        with urllib.request.urlopen(req, timeout=10) as response:
            raw = response.read(2_000_000)
            return json.loads(raw) if raw else {}

    def poll_inbox(self, inbox_path="sovereign-inbox"):
        path = f"/repos/{self.repo}/contents/{quote(inbox_path, safe='/')}?ref={quote(self.branch, safe='')}"
        result = self._request("GET", path)
        items = result if isinstance(result, list) else [result]
        accepted = []
        for item in items:
            if item.get("type") != "file" or not item.get("name", "").endswith(".json"):
                continue
            with self.lock:
                done = self.db.execute("SELECT 1 FROM processed_blobs WHERE sha=?", (item.get("sha"),)).fetchone()
            if done: continue
            blob = self._request("GET", f"/repos/{self.repo}/git/blobs/{item['sha']}")
            raw = base64.b64decode(blob["content"])
            envelope = json.loads(raw)
            signature = envelope.pop("signature", "")
            expected = hmac.new(self.key, canonical(envelope), hashlib.sha256).hexdigest()
            if not hmac.compare_digest(signature, expected):
                raise ValueError("inbox signature invalid: " + item["name"])
            accepted.append({"name":item["name"], "sha":item["sha"], "envelope":envelope})
        return accepted

    def write_outbox(self, name, envelope):
        if "/" in name or not name.endswith(".json"):
            raise ValueError("outbox name must be a simple .json filename")
        signed = dict(envelope)
        signed["signature"] = hmac.new(self.key, canonical(envelope), hashlib.sha256).hexdigest()
        payload = {"message":"sovereign outbox: "+name,
                   "content":base64.b64encode(canonical(signed)).decode(),
                   "branch":self.branch}
        return self._request("PUT", f"/repos/{self.repo}/contents/sovereign-outbox/{quote(name)}", payload)


class LocalBridge:
    """Explicit allowlist: local PeerLink and Ollama only; no implicit cloud fallback."""
    def __init__(self, peerlink=None, ollama=None):
        self.endpoints = {"peerlink":peerlink or "http://127.0.0.1:18990/health",
                          "ollama":ollama or "http://127.0.0.1:11434/api/tags"}
        for url in self.endpoints.values():
            parsed = urlparse(url)
            if parsed.scheme != "http" or parsed.hostname not in ("127.0.0.1", "localhost", "::1"):
                raise ValueError("bridge endpoints must be loopback HTTP endpoints")

    def probe(self):
        result = {}
        for name, url in self.endpoints.items():
            try:
                req = urllib.request.Request(url, headers={"User-Agent":"HeavenzFire-LocalBridge"})
                with urllib.request.urlopen(req, timeout=1.5) as response:
                    result[name] = {"available": 200 <= response.status < 300, "status":response.status}
            except Exception as exc:
                result[name] = {"available":False, "error":type(exc).__name__}
        return result


class SophiaHandshake:
    def __init__(self, key): self.key = key
    def issue(self):
        nonce = secrets.token_urlsafe(24)
        return {"protocol":"heavenzfire.sophia.handshake.v1", "nonce":nonce,
                "issued_at":int(time.time()),
                "proof":hmac.new(self.key, nonce.encode(), hashlib.sha256).hexdigest()}
    def verify(self, packet):
        if not isinstance(packet, dict) or packet.get("protocol") != "heavenzfire.sophia.handshake.v1":
            return False
        nonce, proof = packet.get("nonce", ""), packet.get("proof", "")
        expected = hmac.new(self.key, nonce.encode(), hashlib.sha256).hexdigest()
        return bool(nonce) and hmac.compare_digest(proof, expected)


def create_app():
    token = os.environ.get("HF_CONTROL_TOKEN", "")
    ledger_key = os.environ.get("HF_LEDGER_HMAC_KEY", "").encode()
    if len(token) < 32: raise RuntimeError("Set HF_CONTROL_TOKEN to a random secret of at least 32 characters")
    ledger = EventLedger(os.environ.get("HF_LEDGER_PATH", "./state/heavenzfire-events.jsonl"), ledger_key)
    bridge = LocalBridge(os.environ.get("HF_PEERLINK_URL"), os.environ.get("HF_OLLAMA_URL"))
    router = FractalRouter()
    sophia = SophiaHandshake(ledger_key)

    class Handler(BaseHTTPRequestHandler):
        server_version = "HeavenzFireControlPlane/0.1"
        def log_message(self, fmt, *args): pass
        def _send(self, code, obj):
            data = canonical(obj)
            self.send_response(code); self.send_header("Content-Type","application/json")
            self.send_header("Content-Length",str(len(data))); self.send_header("Cache-Control","no-store")
            self.end_headers(); self.wfile.write(data)
        def _auth(self):
            supplied = self.headers.get("Authorization", "")
            return hmac.compare_digest(supplied, "Bearer " + token)
        def _body(self):
            length = int(self.headers.get("Content-Length", "0"))
            if length < 1 or length > MAX_BODY: raise ValueError("invalid body length")
            return json.loads(self.rfile.read(length))
        def do_GET(self):
            if self.path == "/healthz":
                return self._send(200, {"status":"ok","service":"unifiedfield-control-plane","bind":HOST,"port":PORT})
            if not self._auth(): return self._send(401, {"error":"unauthorized"})
            if self.path == "/v1/status":
                return self._send(200, {"ledger":ledger.verify(),"bridges":bridge.probe(),
                                        "muse":{"mode":"external-api-connector","weights":"not-accessible"}})
            return self._send(404, {"error":"not_found"})
        def do_POST(self):
            if not self._auth(): return self._send(401, {"error":"unauthorized"})
            try:
                body = self._body()
                if self.path == "/v1/events":
                    return self._send(201, ledger.append(body))
                if self.path == "/v1/routes/plan":
                    return self._send(200, router.route(body))
                if self.path == "/v1/sophia/handshake":
                    packet = sophia.issue()
                    ledger.append({"schema":"heavenzfire.event.v1","kind":"sophia.handshake.issued",
                                   "nonce_sha256":hashlib.sha256(packet["nonce"].encode()).hexdigest()})
                    return self._send(200, packet)
                if self.path == "/v1/sophia/verify":
                    return self._send(200, {"valid":sophia.verify(body)})
                return self._send(404, {"error":"not_found"})
            except (ValueError, TypeError, json.JSONDecodeError) as exc:
                return self._send(400, {"error":str(exc)})
    return ThreadingHTTPServer((HOST, PORT), Handler)


if __name__ == "__main__":
    create_app().serve_forever()
