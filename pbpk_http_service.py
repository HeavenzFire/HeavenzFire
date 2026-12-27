"""Loopback-only PBPK emulation HTTP service with append-only SHA-256 provenance."""
import hashlib,hmac,ipaddress,json,math,os,re,subprocess,threading,uuid
from datetime import datetime,timezone
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import zachary_dakota_hulse_pbpk_living_topology as pbpk
ZERO="0"*64
class RequestError(ValueError):
 def __init__(self,status,message): super().__init__(message); self.status=status
def canon(x): return json.dumps(x,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def number(x,name,positive=False):
 if isinstance(x,bool) or not isinstance(x,(int,float)): raise RequestError(400,f"{name} must be a JSON number")
 x=float(x)
 if not math.isfinite(x): raise RequestError(400,f"{name} must be finite")
 if positive and x<=0: raise RequestError(400,f"{name} must be positive")
 return x
def validate_inputs(p):
 if not isinstance(p,dict): raise RequestError(400,"body must be a JSON object")
 allowed={"doses_mg","duration_h","dt_h","interaction_enabled","tumor_enabled"}
 if set(p)-allowed: raise RequestError(400,"unknown fields: "+", ".join(sorted(set(p)-allowed)))
 duration=number(p.get("duration_h",pbpk.DEFAULT_DURATION_H),"duration_h",True)
 dt=number(p.get("dt_h",pbpk.DEFAULT_DT_H),"dt_h",True)
 if duration>240 or dt<.001: raise RequestError(400,"duration_h <= 240 and dt_h >= 0.001 required")
 steps=round(duration/dt)
 if steps>100000: raise RequestError(400,"maximum 100000 emulation steps exceeded")
 if not math.isclose(steps*dt,duration,rel_tol=0,abs_tol=1e-9): raise RequestError(400,"duration_h must be an integer multiple of dt_h")
 interaction=p.get("interaction_enabled",True); tumor=p.get("tumor_enabled",False)
 if type(interaction)is not bool or type(tumor)is not bool: raise RequestError(400,"interaction_enabled and tumor_enabled must be booleans")
 doses=p.get("doses_mg")
 if doses is not None:
  if not isinstance(doses,dict) or not doses: raise RequestError(400,"doses_mg must be a non-empty object")
  clean={}
  for name,value in doses.items():
   if not isinstance(name,str) or name not in pbpk.COMPOUND_REGISTRY: raise RequestError(400,f"unknown compound: {name}")
   dose=number(value,"doses_mg."+name,True)
   if dose>1000000: raise RequestError(400,"dose exceeds 1000000 mg")
   clean[name]=dose
  doses=clean
 out={"duration_h":duration,"dt_h":dt,"interaction_enabled":interaction,"tumor_enabled":tumor}
 if doses is not None: out["doses_mg"]=doses
 return out
def current_commit():
 value=os.getenv("PBPK_COMMIT_SHA") or os.getenv("GITHUB_SHA")
 if value and re.fullmatch("[0-9a-f]{40}",value): return value
 try:
  value=subprocess.run(["git","rev-parse","HEAD"],check=True,capture_output=True,text=True,timeout=2).stdout.strip()
  if re.fullmatch("[0-9a-f]{40}",value): return value
 except (OSError,subprocess.SubprocessError): pass
 raise RuntimeError("exact commit SHA unavailable; set PBPK_COMMIT_SHA")
class ProvenanceStore:
 def __init__(self,path):
  self.path=Path(path); self.path.parent.mkdir(parents=True,exist_ok=True); self.lock=threading.RLock(); self.records={}; self._load()
 def _load(self):
  prev=ZERO
  if not self.path.exists(): return
  with self.path.open("rb") as f:
   for n,line in enumerate(f,1):
    if not line.strip(): continue
    try:
     r=json.loads(line); claimed=r.pop("record_hash")
     if r["previous_hash"]!=prev or not hmac.compare_digest(hashlib.sha256(canon(r)).hexdigest(),claimed): raise ValueError("chain mismatch")
     if not hmac.compare_digest(hashlib.sha256(canon(r["output"])).hexdigest(),r["output_sha256"]): raise ValueError("output digest mismatch")
     r["record_hash"]=claimed; prev=claimed; self.records[r["run_id"]]=r
    except Exception as e: raise RuntimeError(f"invalid provenance at line {n}: {e}") from e
 def append(self,actor,commit,inputs,output):
  with self.lock:
   prev=ZERO
   if self.path.exists():
    with self.path.open("rb") as f:
     for line in f:
      if line.strip(): prev=json.loads(line)["record_hash"]
   r={"schema":"heavenzfire.pbpk.provenance.v1","run_id":str(uuid.uuid4()),"actor":actor,
      "timestamp_utc":datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00","Z"),
      "commit":commit,"inputs":inputs,"output_sha256":hashlib.sha256(canon(output)).hexdigest(),
      "output":output,"previous_hash":prev}
   r["record_hash"]=hashlib.sha256(canon(r)).hexdigest()
   with self.path.open("ab") as f: f.write(canon(r)+b"\n"); f.flush(); os.fsync(f.fileno())
   self.records[r["run_id"]]=r
   return r
 def get(self,key): return self.records.get(key)
 def list(self): return list(self.records.values())[-100:]
 @staticmethod
 def verify_records(records):
  prev=ZERO
  for item in records:
   r=dict(item); claimed=r.pop("record_hash",None)
   if r.get("previous_hash")!=prev or not isinstance(claimed,str): return False
   if not hmac.compare_digest(hashlib.sha256(canon(r)).hexdigest(),claimed): return False
   if not hmac.compare_digest(hashlib.sha256(canon(r["output"])).hexdigest(),r["output_sha256"]): return False
   prev=claimed
  return True
def create_handler(store,token,actor_identity,commit_provider=None):
 if not token or len(token)<24: raise ValueError("PBPK_SERVICE_TOKEN must be at least 24 characters")
 if not isinstance(actor_identity,str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}",actor_identity): raise ValueError("PBPK_SERVICE_ACTOR must be a valid configured identity")
 class H(BaseHTTPRequestHandler):
  server_version="HeavenzFirePBPK/1"; sys_version=""
  def log_message(self,*args): pass
  def send_json(self,status,obj):
   data=canon(obj); self.send_response(status); self.send_header("Content-Type","application/json"); self.send_header("Content-Length",str(len(data))); self.send_header("Cache-Control","no-store"); self.end_headers(); self.wfile.write(data)
  def auth(self):
   a=self.headers.get("Authorization","")
   if not a.startswith("Bearer ") or not hmac.compare_digest(a[7:],token): self.send_json(401,{"error":"unauthorized"}); return None
   actor=self.headers.get("X-PBPK-Actor","")
   if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}",actor): self.send_json(400,{"error":"valid X-PBPK-Actor required"}); return None
   if not hmac.compare_digest(actor,actor_identity): self.send_json(403,{"error":"actor_identity_mismatch"}); return None
   return actor
  def body(self):
   n=self.headers.get("Content-Length","")
   if not n.isdigit(): raise RequestError(411,"Content-Length required")
   if int(n)>65536: raise RequestError(413,"body too large")
   try: return json.loads(self.rfile.read(int(n)).decode(),parse_constant=lambda x:(_ for _ in ()).throw(ValueError("non-finite JSON constant")))
   except (UnicodeDecodeError,json.JSONDecodeError,ValueError) as e: raise RequestError(400,f"invalid JSON: {e}") from e
  def do_GET(self):
   path=urlsplit(self.path).path
   if path=="/health": return self.send_json(200,{"status":"ok","service":"pbpk-emulation","network_scope":"loopback-only"})
   actor=self.auth()
   if actor is None:return
   if path=="/v1/capabilities":
    return self.send_json(200,{"service":"pbpk-emulation","model_type":"pbpk_emulation","endpoints":["GET /health","GET /v1/capabilities","POST /v1/emulations","GET /v1/emulations/{run_id}","GET /v1/provenance"],"compounds":sorted(pbpk.COMPOUND_REGISTRY),"provenance":"append-only-sha256-chain"})
   if path=="/v1/provenance":
    rows=store.list(); return self.send_json(200,{"records":rows,"count":len(rows)})
   if path.startswith("/v1/emulations/"):
    key=path.rsplit("/",1)[-1]; r=store.get(key)
    if r is None:return self.send_json(404,{"error":"run_not_found"})
    return self.send_json(200,{"run_id":key,"output":r["output"],"provenance":{k:r[k] for k in ("actor","timestamp_utc","commit","output_sha256","previous_hash","record_hash")}})
   return self.send_json(404,{"error":"not_found"})
  def do_POST(self):
   if urlsplit(self.path).path!="/v1/emulations":return self.send_json(404,{"error":"not_found"})
   actor=self.auth()
   if actor is None:return
   try:
    inputs=validate_inputs(self.body()); commit=(commit_provider if commit_provider is not None else current_commit)()
    raw=pbpk.multi_emulate(doses_mg=inputs.get("doses_mg"),duration_h=inputs["duration_h"],dt_h=inputs["dt_h"],interaction_enabled=inputs["interaction_enabled"],tumor_enabled=inputs["tumor_enabled"])
    output={k:v for k,v in raw.items() if k not in ("rows","block_ids")}; output["row_count"]=len(raw.get("rows",[]))
    r=store.append(actor,commit,inputs,output)
    return self.send_json(201,{"run_id":r["run_id"],"output":output,"provenance":{k:r[k] for k in ("actor","timestamp_utc","commit","output_sha256","previous_hash","record_hash")}})
   except RequestError as e:return self.send_json(e.status,{"error":str(e)})
   except (ValueError,KeyError) as e:return self.send_json(400,{"error":str(e)})
   except RuntimeError as e:return self.send_json(503,{"error":str(e)})
 return H
def create_server(host="127.0.0.1",port=8765,*,store_path=None,token=None,actor_identity=None):
 try: addr=ipaddress.ip_address(host)
 except ValueError as e: raise ValueError("host must be literal loopback IP") from e
 if not addr.is_loopback: raise ValueError("non-loopback bind refused")
 secret=token if token is not None else os.getenv("PBPK_SERVICE_TOKEN","")
 identity=actor_identity if actor_identity is not None else os.getenv("PBPK_SERVICE_ACTOR","")
 path=store_path if store_path is not None else os.getenv("PBPK_PROVENANCE_PATH","pbpk-provenance.jsonl")
 server=ThreadingHTTPServer((str(addr),int(port)),create_handler(ProvenanceStore(path),secret,identity)); server.daemon_threads=True; return server
def main():
 import argparse
 p=argparse.ArgumentParser(description="Loopback-only PBPK emulation service"); p.add_argument("--host",default="127.0.0.1"); p.add_argument("--port",type=int,default=8765); a=p.parse_args()
 s=create_server(a.host,a.port); print(f"PBPK emulation listening at http://{a.host}:{s.server_port}")
 try:s.serve_forever()
 except KeyboardInterrupt:pass
 finally:s.server_close()
 return 0
if __name__=="__main__":raise SystemExit(main())
