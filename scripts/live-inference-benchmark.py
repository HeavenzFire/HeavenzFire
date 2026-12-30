#!/usr/bin/env python3
"""Offline-only local inference probe. Never installs, downloads, or pulls models."""
import base64, hashlib, json, os, pathlib, re, shutil, subprocess, sys, time, urllib.request
from datetime import datetime, timezone
HOME=pathlib.Path.home()
PROMPT="Write a concise explanation of why reproducible local inference benchmarks matter."
def run(args, timeout=15):
    try: return subprocess.run(args,capture_output=True,text=True,timeout=timeout,check=False)
    except Exception: return None
def digest(path):
    h=hashlib.sha256()
    with open(path,"rb") as f:
        for block in iter(lambda:f.read(1048576),b""): h.update(block)
    return h.hexdigest()
ollama=shutil.which("ollama")
models=[]
if ollama:
    listed=run([ollama,"list"])
    if listed and listed.returncode==0:
        models=[line.split()[0] for line in listed.stdout.splitlines()[1:] if line.split()]
llama=shutil.which("llama-cli") or shutil.which("llama.cpp") or shutil.which("llama")
python_exe=shutil.which("python") or shutil.which("python3") or sys.executable
try:
    import onnxruntime
    ort=True
except Exception: ort=False
cache_roots=[HOME/".ollama/models",HOME/".cache/huggingface/hub",HOME/".cache/llama.cpp",HOME/".cache/onnx"]
def cached_files(suffixes):
    found=[]
    for root in cache_roots:
        if root.exists():
            try:
                for path in root.rglob("*"):
                    if path.is_file() and path.suffix.lower() in suffixes:
                        found.append(path)
                        if len(found)>=2000: return found
            except (OSError,PermissionError): pass
    return found
ggufs=cached_files({".gguf"})
onnx_files=cached_files({".onnx"})
evidence={
 "ollama":{"path":ollama or "","models":models},
 "llamaCli":{"path":shutil.which("llama-cli") or "","cachedGgufCount":len(ggufs)},\n "llamaCpp":{"path":llama or "","cachedGgufCount":len(ggufs)},
 "python":{"path":python_exe or "","available":bool(python_exe)},
 "onnxruntime":{"available":ort,"cachedOnnxCount":len(onnx_files)},
 "cacheRoots":[str(root) for root in cache_roots],
 "networkPolicy":"local-cache-only; no pull, download, install, or external inference"
}
engine=model=model_sha=""
if ollama and models:
    engine,model="ollama",models[0]
    model_name,sep,tag=model.rpartition(":")
    if not sep: model_name,tag=model,"latest"
    parts=model_name.split("/")
    if len(parts)==1: parts=["library",parts[0]]
    manifest=HOME/".ollama/models/manifests/registry.ollama.ai"
    for part in parts: manifest=manifest/part
    manifest=manifest/tag
    try:
        data=json.loads(manifest.read_text(encoding="utf-8"))
        for layer in data.get("layers",[]):
            blob=HOME/".ollama/models/blobs"/layer.get("digest","").replace(":","-",1)
            if blob.is_file() and layer.get("mediaType","").endswith("model"):
                model_sha=digest(blob); break
    except Exception: pass
elif llama and ggufs:
    engine,model="llama.cpp",str(ggufs[0])
    model_sha=digest(ggufs[0])
receipt={
 "schema":"heavenzfire.live-inference-benchmark.receipt.v1",
 "commitSha":os.getenv("GITHUB_SHA",""),
 "runner":os.getenv("RUNNER_NAME","ubuntu-latest"),
 "engine":engine or "none","model":model or "none","modelSha256":model_sha,
 "promptTokens":0,"completionTokens":0,"elapsedMs":0,"tokensPerSec":0,"latencyMs":0,
 "timestamp":datetime.now(timezone.utc).isoformat().replace("+00:00","Z"),
 "detectionEvidence":evidence
}
if engine=="ollama":
    start=time.perf_counter(); first_token=None; prompt_tokens=completion_tokens=0
    request=urllib.request.Request(
      "http://127.0.0.1:11434/api/generate",
      data=json.dumps({"model":model,"prompt":PROMPT,"stream":True,"options":{"num_predict":100,"temperature":0}}).encode(),
      headers={"Content-Type":"application/json"},method="POST")
    try:
        with urllib.request.urlopen(request,timeout=300) as response:
            for raw in response:
                if not raw.strip(): continue
                item=json.loads(raw)
                if first_token is None and item.get("response"):
                    first_token=(time.perf_counter()-start)*1000
                prompt_tokens=item.get("prompt_eval_count",prompt_tokens)
                completion_tokens=item.get("eval_count",completion_tokens)
                if item.get("done"): break
        elapsed=(time.perf_counter()-start)*1000
        if not completion_tokens: raise RuntimeError("missing completion token count")
        receipt.update(promptTokens=int(prompt_tokens),completionTokens=int(completion_tokens),
          elapsedMs=round(elapsed,3),tokensPerSec=round(completion_tokens/(elapsed/1000),6) if elapsed else 0,
          latencyMs=round(first_token if first_token is not None else elapsed,3))
    except Exception as exc:
        evidence["benchmarkError"]=type(exc).__name__
        receipt.update(engine="none",model="none",modelSha256="")
elif engine=="llama.cpp":
    start=time.perf_counter()
    result=run([llama,"-m",model,"-p",PROMPT,"-n","100","--temp","0","--no-display-prompt"],300)
    elapsed=(time.perf_counter()-start)*1000
    output=(result.stdout if result else "")+"\n"+(result.stderr if result else "")
    completion=re.search(r"eval time\s*=\s*[\\d.]+\s*ms\s*/\s*(\\d+)\s*tokens",output,re.I)
    prompt=re.search(r"prompt eval time\s*=\s*[\\d.]+\s*ms\s*/\s*(\\d+)\s*tokens",output,re.I)
    count=int(completion.group(1)) if completion else 0
    if result and result.returncode==0 and count:
        receipt.update(promptTokens=int(prompt.group(1)) if prompt else 0,completionTokens=count,
          elapsedMs=round(elapsed,3),tokensPerSec=round(count/(elapsed/1000),6) if elapsed else 0,
          latencyMs=round(elapsed,3))
    else:
        evidence["benchmarkError"]="llama.cpp did not report token counts"
        receipt.update(engine="none",model="none",modelSha256="")
# Sign canonical unsigned receipt bytes with a per-run Ed25519 key. The public
# key travels with the receipt; the private key is ephemeral and never uploaded.
unsigned=json.dumps(receipt,sort_keys=True,separators=(",",":")).encode()
pathlib.Path("receipt.unsigned.json").write_bytes(unsigned)
generated=run(["openssl","genpkey","-algorithm","ED25519","-out","receipt-signing-key.pem"])
public=run(["openssl","pkey","-in","receipt-signing-key.pem","-pubout","-outform","DER","-out","receipt-public.der"])
signed=run(["openssl","pkeyutl","-sign","-inkey","receipt-signing-key.pem","-rawin","-in","receipt.unsigned.json","-out","receipt-signature.bin"])
if not generated or generated.returncode or not public or public.returncode or not signed or signed.returncode:
    raise SystemExit("Ed25519 signing failed")
receipt["signature"]={
 "algorithm":"Ed25519",
 "publicKeyDerBase64":base64.b64encode(pathlib.Path("receipt-public.der").read_bytes()).decode(),
 "valueBase64":base64.b64encode(pathlib.Path("receipt-signature.bin").read_bytes()).decode()
}
pathlib.Path("receipt-signing-key.pem").unlink(missing_ok=True)
pathlib.Path("live-inference-receipt.json").write_text(json.dumps(receipt,indent=2,sort_keys=True)+"\n",encoding="utf-8")
print(json.dumps(receipt,sort_keys=True))
