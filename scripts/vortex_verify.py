#!/usr/bin/env python3
"""VORTEX v1 local receipt runner. Python 3.10+; stdlib only."""
from __future__ import annotations
import argparse, contextlib, datetime as dt, hashlib, json, os, pathlib, platform, socket, subprocess, sys, tempfile, time, urllib.error, urllib.request, uuid

ROOT=pathlib.Path(__file__).resolve().parents[1]
CFG=ROOT/".vortex"/"config.json"
DEFAULT={"repo":"HeavenzFire/HeavenzFire","branch":"feat/first-green-receipt","edge_url":"https://heavenzfire-mcp.hulszach51.workers.dev","ollama_url":"http://127.0.0.1:11434/v1/chat/completions","model":"qwen2.5:0.5b","rss_cap_mb":6144,"out_dir":".vortex/receipts"}
def config():
 p=CFG if CFG.exists() else ROOT/".vortex"/"config.example.json"
 c=json.loads(p.read_text(encoding="utf-8")); return {**DEFAULT,**c}
def canon(v): return json.dumps(v,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode("utf-8")
def digest(b): return hashlib.sha256(b).hexdigest()
def run(cmd,timeout=5):
 return subprocess.run(cmd,cwd=ROOT,capture_output=True,text=True,timeout=timeout,check=False)
def git_state():
 b=run(["git","branch","--show-current"]); c=run(["git","rev-parse","HEAD"]); d=run(["git","status","--porcelain"])
 return {"repo":"HeavenzFire/HeavenzFire","branch":b.stdout.strip(),"commit":c.stdout.strip(),"dirty":bool(d.stdout.strip())}
def machine():
 osname=platform.system(); arch=platform.machine()
 stable="unknown"
 for f in (pathlib.Path("/etc/machine-id"),pathlib.Path("/sys/class/dmi/id/product_uuid")):
  try:
   val=f.read_text().strip()
   if val: stable=val;break
  except OSError: pass
 mid=digest(f"v1|{osname}|{arch}|{stable}".encode())
 try:
  import psutil
  ram=round(psutil.virtual_memory().total/1048576)
 except Exception:
  if os.name=='nt':
   import ctypes
   class MEMORYSTATUSEX(ctypes.Structure):
    _fields_=[('dwLength',ctypes.c_ulong),('dwMemoryLoad',ctypes.c_ulong),('ullTotalPhys',ctypes.c_ulonglong),('ullAvailPhys',ctypes.c_ulonglong),('ullTotalPageFile',ctypes.c_ulonglong),('ullAvailPageFile',ctypes.c_ulonglong),('ullTotalVirtual',ctypes.c_ulonglong),('ullAvailVirtual',ctypes.c_ulonglong),('ullAvailExtendedVirtual',ctypes.c_ulonglong)]
   ms=MEMORYSTATUSEX();ms.dwLength=ctypes.sizeof(ms);ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(ms));ram=round(ms.ullTotalPhys/1048576)
  else: ram=1
 return {"machine_id":mid,"hostname":socket.gethostname(),"os":osname,"arch":arch,"ram_mb":ram}
@contextlib.contextmanager
def lock(path):
 path.parent.mkdir(parents=True,exist_ok=True); f=path.open("a+")
 try:
  if os.name=="nt":
   import msvcrt
   while True:
    try: msvcrt.locking(f.fileno(),msvcrt.LK_LOCK,1);break
    except OSError: time.sleep(.05)
  else:
   import fcntl; fcntl.flock(f,fcntl.LOCK_EX)
  yield
 finally:
  if os.name=="nt":
   try: f.seek(0);msvcrt.locking(f.fileno(),msvcrt.LK_UNLCK,1)
   except Exception: pass
  else:
   import fcntl;fcntl.flock(f,fcntl.LOCK_UN)
  f.close()
def atomic(path,data):
 path.parent.mkdir(parents=True,exist_ok=True)
 fd,tmp=tempfile.mkstemp(dir=str(path.parent),prefix=".tmp-")
 try:
  with os.fdopen(fd,"wb") as f:f.write(data);f.flush();os.fsync(f.fileno())
  os.replace(tmp,path)
 finally:
  if os.path.exists(tmp):os.unlink(tmp)
def outdir(c): return ROOT/c["out_dir"]
def read_chain(c):
 d=outdir(c); items=[]
 for p in sorted(d.glob("*.json")):
  if p.name in ("head.json",):continue
  try: items.append(json.loads(p.read_text(encoding="utf-8")))
  except Exception: continue
 return sorted(items,key=lambda x:x["seq"])
def verify_chain(c):
 items=read_chain(c); prev="GENESIS"; seq=1
 for r in items:
  raw=dict(r); claimed=raw.pop("receipt_hash",None)
  if r["seq"]!=seq or r["prev_hash"]!=prev or digest(canon(raw))!=claimed:return False
  prev=claimed;seq+=1
 return True
def ollama_ping(c):
 body={"model":c["model"],"messages":[{"role":"user","content":"Reply exactly: VORTEX_PING_OK"}],"stream":False}
 req=urllib.request.Request(c["ollama_url"],data=json.dumps(body).encode(),headers={"content-type":"application/json"})
 with urllib.request.urlopen(req,timeout=20) as res:data=json.loads(res.read())
 text=data.get("choices",[{}])[0].get("message",{}).get("content","")
 usage=data.get("usage",{})
 if text.strip()!="VORTEX_PING_OK":raise RuntimeError("unexpected inference response")
 return {"brain":"dots-router:"+c["model"],"calls":1,"input_tokens":int(usage.get("prompt_tokens",0)),"output_tokens":int(usage.get("completion_tokens",0))}
def process_rss_mb():
 try:
  import psutil
  return psutil.Process().memory_info().rss/1048576
 except Exception:
  if os.name=='nt':
   import ctypes
   class PMC(ctypes.Structure):
    _fields_=[('cb',ctypes.c_ulong),('PageFaultCount',ctypes.c_ulong),('PeakWorkingSetSize',ctypes.c_size_t),('WorkingSetSize',ctypes.c_size_t),('QuotaPeakPagedPoolUsage',ctypes.c_size_t),('QuotaPagedPoolUsage',ctypes.c_size_t),('QuotaPeakNonPagedPoolUsage',ctypes.c_size_t),('QuotaNonPagedPoolUsage',ctypes.c_size_t),('PagefileUsage',ctypes.c_size_t),('PeakPagefileUsage',ctypes.c_size_t)]
   p=PMC();p.cb=ctypes.sizeof(p);ctypes.windll.psapi.GetProcessMemoryInfo(ctypes.windll.kernel32.GetCurrentProcess(),ctypes.byref(p),p.cb);return p.WorkingSetSize/1048576
  pages=int(pathlib.Path('/proc/self/statm').read_text().split()[1]);return pages*os.sysconf('SC_PAGE_SIZE')/1048576
def check(name,fn):
 start=time.monotonic(); evidence=""
 try: evidence=str(fn()); passed=True
 except Exception as e: evidence=type(e).__name__+":"+str(e);passed=False
 return {"name":name,"passed":passed,"duration_ms":int((time.monotonic()-start)*1000),"evidence_hash":digest(evidence.encode())}
def timestamp_within_future_skew(timestamp, now=None):
 if now is None: now=dt.datetime.now(dt.timezone.utc)
 parsed=dt.datetime.fromisoformat(timestamp.replace("Z","+00:00"))
 return parsed <= now + dt.timedelta(seconds=300)
def build(c):
 git=git_state(); m=machine()
 inf=[]
 def slice_run():
  rss=process_rss_mb()
  if rss>float(c['rss_cap_mb']): raise RuntimeError('RSS_CAP_EXCEEDED')
  counters=ollama_ping(c);inf.append(counters);return counters
 checks=[
  check('git_clean_check',lambda: (_ for _ in ()).throw(RuntimeError('dirty working tree')) if git['dirty'] else 'clean'),
  check('manifest_hash',lambda:digest((ROOT/'schemas/receipt.v1.json').read_bytes())),
  check('slice_smoke',slice_run),
  check('chain_self_check',lambda:verify_chain(c))
 ]
 items=read_chain(c);seq=len(items)+1;prev=items[-1]["receipt_hash"] if items else "GENESIS"
 now=dt.datetime.now(dt.timezone.utc)
 r={"schema_version":"1.0","receipt_id":str(uuid.uuid4()),"seq":seq,"timestamp_utc":now.isoformat(timespec="milliseconds").replace("+00:00","Z"),"repo":c["repo"],"branch":git["branch"] or c["branch"],"prev_hash":prev,"machine":m,"git":git,"checks":checks,"inference_counters":inf,"green":False}
 r["receipt_hash"]=digest(canon(r))
 future=dt.datetime.fromisoformat(r["timestamp_utc"].replace("Z","+00:00"))>now+dt.timedelta(seconds=300)
 r["green"]=all(x["passed"] for x in checks) and not git["dirty"] and verify_chain(c) and not future
 # green is covered by hash; recompute after setting final value.
 r["receipt_hash"]=digest(canon({k:v for k,v in r.items() if k!="receipt_hash"}))
 return r
def write_receipt(c,r):
 d=outdir(c);d.mkdir(parents=True,exist_ok=True)
 atomic(d/(f"{r['seq']:08d}-{r['receipt_hash']}.json"),canon(r))
 atomic(d/"head.json",canon({"repo":r["repo"],"branch":r["branch"],"seq":r["seq"],"receipt_hash":r["receipt_hash"]}))
 atomic(d/"LATEST.txt",(f"{r['seq']} {r['receipt_hash']}\n").encode())
def edge(c,method,path,payload=None,headers=None):
 data=None if payload is None else canon(payload)
 h={"content-type":"application/json","authorization":"Bearer "+os.environ.get("VORTEX_EDGE_TOKEN","")}
 h.update(headers or {})
 req=urllib.request.Request(c["edge_url"].rstrip("/")+path,data=data,headers=h,method=method)
 with urllib.request.urlopen(req,timeout=10) as res:return res.status,json.loads(res.read() or b"{}")
def flush(c):
 d=outdir(c);pending=sorted((d/"outbox").glob("*.json")) if (d/"outbox").exists() else []
 sent=0
 for p in pending:
  r=json.loads(p.read_text()); 
  try:
   status,_=edge(c,"POST","/v1/receipts",r,{"Idempotency-Key":r["receipt_hash"]})
   if status in (200,201):p.unlink();sent+=1
  except Exception: break
 return sent
def cmd_run(c):
 with lock(outdir(c)/".lock"):
  r=build(c);write_receipt(c,r)
  try:
   status,_=edge(c,"POST","/v1/receipts",r,{"Idempotency-Key":r["receipt_hash"]})
   if status not in (200,201):raise RuntimeError("edge rejected receipt")
  except Exception:
   atomic(outdir(c)/"outbox"/(f"{r['seq']:08d}-{r['receipt_hash']}.json"),canon(r))
  print(json.dumps(r,indent=2));return 0 if r["green"] else 1
def main():
 p=argparse.ArgumentParser();p.add_argument("command",choices=["run","verify","flush-outbox","head"]);a=p.parse_args();c=config()
 if a.command=="run":return cmd_run(c)
 if a.command=="verify":print("CHAIN_OK" if verify_chain(c) else "CHAIN_INVALID");return 0 if verify_chain(c) else 1
 if a.command=="flush-outbox":print(json.dumps({"flushed":flush(c)}));return 0
 h=outdir(c)/"head.json";print(h.read_text() if h.exists() else json.dumps({"seq":0,"hash":"GENESIS"}));return 0
if __name__=="__main__":sys.exit(main())
