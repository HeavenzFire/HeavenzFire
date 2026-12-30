#!/usr/bin/env python3
"""Offline-only local inference probe. Never installs, downloads, or pulls models."""
import base64, hashlib, json, os, pathlib, shutil, subprocess, sys, time, urllib.request, re
from datetime import datetime, timezone
HOME=pathlib.Path.home()
PROMPT="Write a concise explanation of why reproducible local inference benchmarks matter."
def run(args, timeout=15):
    try: return subprocess.run(args,capture_output=True,text=True,timeout=timeout,check=False)
    except Exception: return None
def digest(path):
    h=hashlib.sha256()
    with open(path,"rb") as f:
        for b in iter(lambda:f.read(1048576),b""): h.update(b)
    return h.hexdigest()
ollama=shutil.which("ollama")
models=[]
if ollama:
    p=run([ollama,"list"])
    if p and p.returncode==0:
        models=[x.split()[0] for x in p.stdout.splitlines()[1:] if x.split()]
llama=shutil.which("llama-cli") or shutil.which("llama.cpp") or shutil.which("llama")
python_exe=shutil.which("python3") or sys.executable
try:
    import onnxruntime
    ort=True
except Exception: ort=False
roots=[HOME/".cache/huggingface/hub",HOME/".cache/llama.cpp",HOME/".ollama/models",HOME/".cache/onnx"]
def files(suffixes):
    out=[]
    for root in roots:
        if root.exists():
            try:
                for p in root.rglob("*"):
                    if p.is_file() and p.suffix.lower() in suffixes:
                        out.append(p)
                        if len(out)>=2000: return out
            except (OSError,PermissionError): pass
    return out
ggufs=files({".gguf"}); onnx_files=files({".onnx"})
evidence={"ollama":{"path":ollama or "","models":models},"llamaCli":{"path":llama or "","cachedGgufCount":len(ggufs)},"python":{"path":python_exe or "","available":bool(python_exe)},"onnxruntime":{"available":ort,"cachedOnnxCount":len(onnx_files)},"cacheRoots":[str(x) for x in roots],"networkPolicy":"local-cache-only; no pull, download, install, or external inference"}
engine=model=model_sha=""
if ollama and models:
    engine,model="ollama",models[0]
    for mf in (HOME/".ollama/models/manifests").rglob("*") if (HOME/".ollama/models/manifests").exists() else []:
        if mf.is_file():
            try:
                obj=json.loads(mf.read_text())
                for layer in obj.get("layers",[]):
                    dg=layer.get("digest","")
                    blob=HOME/".ollama/models/blobs"/dg.replace(":","-",1)
                    if blob.is_file() and layer.get("mediaType","").endswith("model"):
                        model_sha=digest(blob); break
            except Exception: pass
        if model_sha: break
elif llama and ggufs:
    engine,model="llama.cpp",str(ggufs[0]); model_sha=digest(ggufs[0])
receipt={"schema":"heavenzfire.live-inference-benchmark.receipt.v1","commitSha":os.getenv("GITHUB_SHA",""),"runner":os.getenv("RUNNER_NAME","ubuntu-latest"),"engine":engine or "none","model":model or "none","modelSha256":model_sha,"promptTokens":0,"completionTokens":0,"elapsedMs":0,"tokensPerSec":0,"latencyMs":0,"timestamp":datetime.now(timezone.utc).isoformat().replace("+00:00","Z"),"detectionEvidence":evidence}
if engine=="ollama":
    start=time.perf_counter(); first=None; pt=ct=0
    req=urllib.request.Request("http://127.0.0.1:11434/api/generate",data=json.dumps({"model":model,"prompt":PROMPT,"stream":True,"options":{"num_predict":100,"temperature":0}}).encode(),headers={"Content-Type":"application/json"},method="POST")
    try:
        with urllib.request.urlopen(req,timeout=300) as response:
            for raw in response:
                if not raw.strip(): continue
                item=json.loads(raw)
                if first is None and item.get("response"): first=(time.perf_counter()-start)*1000
                pt=item.get("prompt_eval_count",pt); ct=item.get("eval_count",ct)
                if item.get("done"): break
        elapsed=(time.perf_counter()-start)*1000
        if not ct: raise RuntimeError("missing completion token count")
        receipt.update(promptTokens=int(pt),completionTokens=int(ct),elapsedMs=round(elapsed,3),tokensPerSec=round(ct/(elapsed/1000),6) if elapsed else 0,latencyMs=round(first if first is not None else elapsed,3))
    except Exception as exc:
        evidence["benchmarkError"]=type(exc).__name__; receipt.update(engine="none",model="none",modelSha256="")
elif engine=="llama.cpp":
    start=time.perf_counter()
    p=run([llama,"-m",model,"-p",PROMPT,"-n","100","--temp","0","--no-display-prompt"],300)
    elapsed=(time.perf_counter()-start)*1000
    output=((p.stdout if p else "")+"\n"+(p.stderr if p else ""))
    cm=re.search(r"eval time\s*=\s*[\d.]+\s*ms\s*/\s*(\d+)\s*tokens",output,re.I)
    pm=re.search(r"prompt eval time\s*=\s*[\d.]+\s*ms\s*/\s*(\d+)\s*tokens",output,re.I)
    count=int(cm.group(1)) if cm else 0
    if p and p.returncode==0 and count:
        receipt.update(promptTokens=int(pm.group(1)) if pm else 0,completionTokens=count,elapsedMs=round(elapsed,3),tokensPerSec=round(count/(elapsed/1000),6) if elapsed else 0,latencyMs=round(elapsed,3))
    else:
        evidence["benchmarkError"]="llama.cpp did not report token counts"; receipt.update(engine="none",model="none",modelSha256="")
unsigned=json.dumps(receipt,sort_keys=True,separators=(",",":")).encode()
pathlib.Path("receipt.unsigned.json").write_bytes(unsigned)
g=run(["openssl","genpkey","-algorithm","ED25519","-out","receipt-signing-key.pem"])
pub=run(["openssl","pkey","-in","receipt-signing-key.pem","-pubout","-outform","DER"])
sig=run(["openssl","pkeyutl","-sign","-inkey","receipt-signing-key.pem","-rawin","-in","receipt.unsigned.json"])
if not g or g.returncode or not pub or pub.returncode or not sig or sig.returncode: raise SystemExit("Ed25519 signing unavailable")
receipt["signature"]={"algorithm":"Ed25519","publicKeyDerBase64":base64.b64encode(pub.stdout.encode()).decode(),"valueBase64":base64.b64encode(sig.stdout.encode()).decode()}
pathlib.Path("live-inference-receipt.json").write_text(json.dumps(receipt,indent=2,sort_keys=True)+"\n")
print(json.dumps(receipt,sort_keys=True))
