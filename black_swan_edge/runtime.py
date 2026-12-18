"""Local-only quota-aware edge runtime for owner-authorized IoT hubs."""
from __future__ import annotations
import argparse, collections, hashlib, hmac, http.server, ipaddress, json, os, secrets, sqlite3, threading, time, urllib.error, urllib.parse, urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

BIND = "127.0.0.1"
PORT = 8766
OLLAMA = "http://127.0.0.1:11434"
UNIFIED_FIELD = "http://127.0.0.1:8765"

def loopback_url(value: str) -> str:
    u = urllib.parse.urlparse(value)
    if u.scheme != "http" or not u.hostname or u.username or u.password:
        raise ValueError("only credential-free http loopback URLs are permitted")
    try: address = ipaddress.ip_address(u.hostname)
    except ValueError as exc: raise ValueError("literal loopback IP required; DNS is denied") from exc
    if not address.is_loopback or u.port is None or not 1 <= u.port <= 65535:
        raise ValueError("egress denied: explicit loopback IP and port required")
    return value.rstrip("/")

class EgressPolicy:
    def validate(self, url: str) -> str: return loopback_url(url)

@dataclass
class WindowQuota:
    limit: int
    window: float
    clock: Any = time.monotonic
    events: collections.deque = field(default_factory=collections.deque)
    lock: threading.Lock = field(default_factory=threading.Lock)
    def __post_init__(self):
        if self.limit < 1 or self.window <= 0: raise ValueError("positive quota limit/window required")
    def acquire(self, cost: int = 1) -> tuple[bool, float]:
        if cost < 1 or cost > self.limit: return False, self.window
        with self.lock:
            now = self.clock()
            while self.events and now - self.events[0] >= self.window: self.events.popleft()
            if len(self.events) + cost > self.limit:
                return False, max(0.0, self.window - (now - self.events[0]))
            self.events.extend([now] * cost)
            return True, 0.0
    def snapshot(self):
        with self.lock:
            now = self.clock()
            while self.events and now - self.events[0] >= self.window: self.events.popleft()
            return {"limit": self.limit, "window_seconds": self.window, "used": len(self.events), "remaining": self.limit-len(self.events)}

@dataclass(order=True)
class WorkItem:
    priority: tuple[int, int]
    task_id: str = field(compare=False)
    tier: str = field(compare=False)
    payload: dict = field(compare=False)

class HierarchicalScheduler:
    TIERS = {"hub": 0, "site": 1, "device": 2, "sensor": 3}
    def __init__(self, capacity=256):
        if capacity < 1: raise ValueError("capacity must be positive")
        self.capacity, self.heap, self.seq, self.rejected = capacity, [], 0, 0
        self.lock = threading.Condition()
    def submit(self, task_id, tier, payload):
        import heapq
        if tier not in self.TIERS: raise ValueError("unknown hierarchy tier")
        with self.lock:
            if len(self.heap) >= self.capacity: self.rejected += 1; return False
            self.seq += 1
            heapq.heappush(self.heap, WorkItem((self.TIERS[tier], self.seq), task_id, tier, payload))
            self.lock.notify()
            return True
    def take(self, timeout=0):
        import heapq
        with self.lock:
            if not self.heap and timeout > 0: self.lock.wait(timeout)
            return heapq.heappop(self.heap) if self.heap else None
    def snapshot(self):
        with self.lock:
            return {"pending": len(self.heap), "capacity": self.capacity, "rejected": self.rejected,
                    "by_tier": {t: sum(x.tier == t for x in self.heap) for t in self.TIERS}}

class Ledger:
    def __init__(self, path):
        self.path = str(path); Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()
        with self.connect() as db:
            db.execute("CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,ts REAL,kind TEXT,subject TEXT,body TEXT)")
    def connect(self):
        db = sqlite3.connect(self.path, timeout=5); db.execute("PRAGMA journal_mode=WAL"); db.execute("PRAGMA synchronous=FULL"); return db
    def append(self, kind, subject, body):
        raw = json.dumps(body, sort_keys=True, separators=(",",":"))
        with self.lock, self.connect() as db:
            db.execute("INSERT INTO events(ts,kind,subject,body) VALUES(?,?,?,?)", (time.time(),kind,subject,raw))
    def recent(self, limit=100):
        with self.connect() as db: rows = db.execute("SELECT id,ts,kind,subject,body FROM events ORDER BY id DESC LIMIT ?",(limit,)).fetchall()
        return [{"id":r[0],"ts":r[1],"kind":r[2],"subject":r[3],"body":json.loads(r[4])} for r in rows]

class DeviceRegistry:
    def __init__(self, devices=None): self.keys = {k:v.encode() for k,v in (devices or {}).items()}
    @staticmethod
    def sign(device_id, body, key):
        raw = json.dumps(body,sort_keys=True,separators=(",",":")).encode()
        return hmac.new(key.encode(),raw,hashlib.sha256).hexdigest()
    def authenticate(self, device_id, body, signature):
        key = self.keys.get(device_id)
        if not key: return False
        raw = json.dumps(body,sort_keys=True,separators=(",",":")).encode()
        return hmac.compare_digest(hmac.new(key,raw,hashlib.sha256).hexdigest(),signature)

class OllamaRouter:
    def __init__(self, base=OLLAMA, timeout=15):
        self.base = loopback_url(base); self.timeout = timeout
    def generate(self, model, prompt):
        if not model or len(model)>128 or len(prompt)>12000: raise ValueError("model/prompt outside configured bounds")
        url = loopback_url(self.base + "/api/generate")
        data = json.dumps({"model":model,"prompt":prompt,"stream":False}).encode()
        req = urllib.request.Request(url,data=data,headers={"Content-Type":"application/json"},method="POST")
        try:
            with urllib.request.urlopen(req,timeout=self.timeout) as res: result=json.loads(res.read(1_000_001))
        except urllib.error.URLError as exc: raise RuntimeError("local Ollama unavailable") from exc
        if not isinstance(result,dict) or "response" not in result: raise RuntimeError("Ollama response schema invalid")
        return {"model":result.get("model",model),"response":result["response"],"done":bool(result.get("done",False))}

class EdgeRuntime:
    def __init__(self, data_dir, *, capacity=256, quota_limit=30, quota_window=60, devices=None, ollama_url=OLLAMA, unified_field_url=UNIFIED_FIELD):
        self.data_dir=Path(data_dir); self.data_dir.mkdir(parents=True,exist_ok=True)
        self.scheduler=HierarchicalScheduler(capacity); self.quota=WindowQuota(quota_limit,quota_window)
        self.ollama=OllamaRouter(ollama_url); self.unified_field=loopback_url(unified_field_url)
        self.registry=DeviceRegistry(devices); self.ledger=Ledger(self.data_dir/"ledger.sqlite3")
        self.started=time.time(); self.seen=set(); self.token=self._token()
    def _token(self):
        p=self.data_dir/"api.token"
        if p.exists(): return p.read_text(encoding="utf-8").strip()
        token=os.environ.get("BLACK_SWAN_API_TOKEN") or secrets.token_urlsafe(32)
        try:
            fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
            with os.fdopen(fd,"w",encoding="utf-8") as f: f.write(token+"\n")
        except FileExistsError: token=p.read_text(encoding="utf-8").strip()
        try: os.chmod(p,0o600)
        except OSError: pass
        return token
    def watchers(self, saturation=None):
        if saturation is None:
            q=self.quota.snapshot(); s=self.scheduler.snapshot()
            saturation=max(q["used"]/q["limit"],s["pending"]/s["capacity"])
        return {"hub":"degraded" if saturation>=.9 else "ready","site":"local-only",
                "device":"observed" if self.seen else ("configured" if self.registry.keys else "not_configured"),
                "sensor":"observed" if self.seen else "not_configured"}
    def status(self):
        q=self.quota.snapshot(); s=self.scheduler.snapshot(); sat=max(q["used"]/q["limit"],s["pending"]/s["capacity"])
        return {"service":"black-swan-edge","state":"degraded" if sat>=.9 else "ready","bind":f"{BIND}:{PORT}",
                "uptime_seconds":round(time.time()-self.started,3),"quota":q,"scheduler":s,"saturation":round(sat,4),
                "watchers":self.watchers(sat),"egress":"default-deny-loopback-only","ollama":self.ollama.base,"unified_field":self.unified_field}
    def submit(self,tier,payload):
        ok,retry=self.quota.acquire()
        if not ok:
            self.ledger.append("quota_rejected",tier,{"retry_after_seconds":round(retry,3)})
            return {"accepted":False,"reason":"quota_saturated","retry_after_seconds":round(retry,3)}
        task=secrets.token_hex(12); accepted=self.scheduler.submit(task,tier,payload)
        self.ledger.append("task_accepted" if accepted else "queue_rejected",task,{"tier":tier})
        return {"accepted":accepted,"task_id":task if accepted else None,"reason":None if accepted else "queue_full"}
    def ingest(self,device,body,signature):
        if not self.registry.authenticate(device,body,signature):
            self.ledger.append("device_rejected",device,{"reason":"unknown_device_or_bad_signature"}); return False
        self.seen.add(device); self.ledger.append("iot_event",device,body); return True

class Handler(http.server.BaseHTTPRequestHandler):
    runtime: EdgeRuntime
    server_version="BlackSwanEdge/0.1"
    def log_message(self,*args): return
    def send_json(self,code,obj):
        raw=json.dumps(obj,separators=(",",":")).encode(); self.send_response(code)
        self.send_header("Content-Type","application/json; charset=utf-8"); self.send_header("Content-Length",str(len(raw)))
        self.send_header("Cache-Control","no-store"); self.send_header("X-Content-Type-Options","nosniff"); self.end_headers(); self.wfile.write(raw)
    def authorized(self): return hmac.compare_digest(self.headers.get("Authorization",""),"Bearer "+self.runtime.token)
    def read_body(self):
        n=int(self.headers.get("Content-Length","0"))
        if not 1<=n<=16384: raise ValueError("body must be 1..16384 bytes")
        obj=json.loads(self.rfile.read(n))
        if not isinstance(obj,dict): raise ValueError("JSON object required")
        return obj
    def do_GET(self):
        if self.path=="/health": self.send_json(200,{"ok":True,"service":"black-swan-edge"})
        elif self.path=="/v1/status": self.send_json(200,self.runtime.status())
        elif self.path=="/v1/watchers": self.send_json(200,{"watchers":self.runtime.watchers(),"hierarchy":["hub","site","device","sensor"]})
        elif self.path=="/v1/events":
            if not self.authorized(): self.send_json(401,{"error":"unauthorized"})
            else: self.send_json(200,{"events":self.runtime.ledger.recent()})
        else: self.send_json(404,{"error":"not_found"})
    def do_POST(self):
        if not self.authorized(): self.send_json(401,{"error":"unauthorized"}); return
        try:
            b=self.read_body()
            if self.path=="/v1/tasks":
                r=self.runtime.submit(str(b.get("tier","device")),b.get("payload",{})); self.send_json(202 if r["accepted"] else 429,r)
            elif self.path=="/v1/iot/events":
                ok=self.runtime.ingest(str(b.get("device_id","")),b.get("event",{}),str(b.get("signature","")))
                self.send_json(202 if ok else 403,{"accepted":ok})
            elif self.path=="/v1/infer":
                ok,retry=self.runtime.quota.acquire()
                if not ok: self.send_json(429,{"error":"quota_saturated","retry_after_seconds":round(retry,3)}); return
                r=self.runtime.ollama.generate(str(b.get("model","qwen2.5:3b")),str(b.get("prompt","")))
                self.runtime.ledger.append("inference",r["model"],{"done":r["done"]}); self.send_json(200,r)
            else: self.send_json(404,{"error":"not_found"})
        except (ValueError,json.JSONDecodeError) as exc: self.send_json(400,{"error":str(exc)})
        except RuntimeError as exc: self.send_json(503,{"error":str(exc)})

def serve(runtime, bind=BIND, port=PORT):
    if not ipaddress.ip_address(bind).is_loopback: raise ValueError("loopback bind required; LAN exposure prohibited")
    Handler.runtime=runtime; server=http.server.ThreadingHTTPServer((bind,port),Handler); server.daemon_threads=True
    try: server.serve_forever(poll_interval=.25)
    finally: server.server_close()

def main():
    p=argparse.ArgumentParser(); p.add_argument("--data-dir",default=os.environ.get("BLACK_SWAN_DATA","./data/black-swan"))
    p.add_argument("--bind",default=BIND); p.add_argument("--port",type=int,default=PORT); p.add_argument("--capacity",type=int,default=256)
    p.add_argument("--quota-limit",type=int,default=30); p.add_argument("--quota-window",type=float,default=60)
    p.add_argument("--ollama-url",default=OLLAMA); p.add_argument("--unified-field-url",default=UNIFIED_FIELD); a=p.parse_args()
    serve(EdgeRuntime(a.data_dir,capacity=a.capacity,quota_limit=a.quota_limit,quota_window=a.quota_window,ollama_url=a.ollama_url,unified_field_url=a.unified_field_url),a.bind,a.port)
if __name__=="__main__": main()
