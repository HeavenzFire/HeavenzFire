#!/usr/bin/env python3
"""Loopback-first OpenAI-compatible gateway for Ollama and vLLM."""
import json, os, time, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

HOST=os.getenv("HF_SERVING_HOST","127.0.0.1")
PORT=int(os.getenv("HF_SERVING_PORT","8765"))
OLLAMA_URL=os.getenv("HF_OLLAMA_URL","http://127.0.0.1:11434").rstrip("/")
VLLM_URL=os.getenv("HF_VLLM_URL","http://127.0.0.1:8000").rstrip("/")
DEFAULT_PROVIDER=os.getenv("HF_DEFAULT_PROVIDER","ollama").lower()
TIMEOUT=float(os.getenv("HF_SERVING_TIMEOUT_SECONDS","60"))
MAX_BODY=int(os.getenv("HF_SERVING_MAX_BODY_BYTES",str(2*1024*1024)))
TOKEN=os.getenv("HF_SERVING_API_TOKEN","")
ALLOW_REMOTE=os.getenv("HF_SERVING_ALLOW_REMOTE","0")=="1"

def validate_endpoint(name,url):
    p=urlparse(url)
    if p.scheme not in ("http","https") or not p.hostname: raise ValueError(name+" must be an absolute HTTP(S) URL")
    if not ALLOW_REMOTE and p.hostname not in ("127.0.0.1","localhost","::1"):
        raise ValueError(name+" must target loopback unless HF_SERVING_ALLOW_REMOTE=1")
validate_endpoint("HF_OLLAMA_URL",OLLAMA_URL); validate_endpoint("HF_VLLM_URL",VLLM_URL)
if DEFAULT_PROVIDER not in ("ollama","vllm"): raise ValueError("HF_DEFAULT_PROVIDER must be ollama or vllm")

def select_provider(model):
    for prefix,provider in (("ollama/","ollama"),("vllm/","vllm"),("ollama:","ollama"),("vllm:","vllm")):
        if model.startswith(prefix): return provider,model[len(prefix):]
    return DEFAULT_PROVIDER,model

def ollama_payload(payload,model):
    messages=payload.get("messages")
    if not isinstance(messages,list) or not messages: raise ValueError("messages must be a non-empty array")
    options={}
    for src,dst in (("temperature","temperature"),("top_p","top_p"),("max_tokens","num_predict")):
        if src in payload: options[dst]=payload[src]
    return {"model":model,"messages":messages,"stream":False,"options":options}

def ollama_to_openai(data,model):
    msg=data.get("message") or {}
    prompt=data.get("prompt_eval_count",0); completion=data.get("eval_count",0)
    return {"id":data.get("created_at","ollama-response"),"object":"chat.completion","created":int(time.time()),
      "model":model,"choices":[{"index":0,"message":{"role":msg.get("role","assistant"),"content":msg.get("content","")},
      "finish_reason":"stop" if data.get("done",True) else None}],
      "usage":{"prompt_tokens":prompt,"completion_tokens":completion,"total_tokens":prompt+completion}}

def request_json(url,payload=None):
    body=None if payload is None else json.dumps(payload).encode()
    req=urllib.request.Request(url,data=body,headers={"Content-Type":"application/json"})
    with urllib.request.urlopen(req,timeout=TIMEOUT) as response: raw=response.read(MAX_BODY+1)
    if len(raw)>MAX_BODY: raise ValueError("upstream response exceeds configured size limit")
    return json.loads(raw.decode())

def provider_health():
    result={}
    for name,url,path in (("ollama",OLLAMA_URL,"/api/tags"),("vllm",VLLM_URL,"/v1/models")):
        start=time.monotonic()
        try:
            data=request_json(url+path)
            result[name]={"ok":True,"latency_ms":round((time.monotonic()-start)*1000,2),
                          "models":len(data.get("models",data.get("data",[])))}
        except Exception as exc: result[name]={"ok":False,"error":type(exc).__name__}
    return result

class Handler(BaseHTTPRequestHandler):
    server_version="HeavenzFireModelGateway/0.1"
    def send_json(self,status,data):
        raw=json.dumps(data,separators=(",",":")).encode()
        self.send_response(status); self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(raw))); self.send_header("Cache-Control","no-store")
        self.end_headers(); self.wfile.write(raw)
    def authorized(self):
        return not TOKEN or self.headers.get("Authorization","")==("Bearer "+TOKEN)
    def do_GET(self):
        if not self.authorized(): return self.send_json(401,{"error":{"message":"unauthorized","type":"auth_error"}})
        if self.path=="/healthz":
            health=provider_health(); ok=any(x["ok"] for x in health.values())
            return self.send_json(200 if ok else 503,{"status":"ok" if ok else "degraded","providers":health})
        if self.path=="/v1/models":
            models=[]
            for provider,base,path in (("ollama",OLLAMA_URL,"/api/tags"),("vllm",VLLM_URL,"/v1/models")):
                try:
                    data=request_json(base+path)
                    for item in data.get("models",data.get("data",[])):
                        mid=item.get("name") or item.get("id")
                        if mid: models.append({"id":provider+"/"+mid,"object":"model","owned_by":provider})
                except Exception: pass
            return self.send_json(200,{"object":"list","data":models})
        return self.send_json(404,{"error":{"message":"not found","type":"not_found"}})
    def do_POST(self):
        if not self.authorized(): return self.send_json(401,{"error":{"message":"unauthorized","type":"auth_error"}})
        if self.path!="/v1/chat/completions": return self.send_json(404,{"error":{"message":"not found","type":"not_found"}})
        try:
            length=int(self.headers.get("Content-Length","0"))
            if length<=0 or length>MAX_BODY: return self.send_json(413,{"error":{"message":"invalid request size","type":"request_error"}})
            payload=json.loads(self.rfile.read(length).decode()); model=payload.get("model","")
            if not isinstance(model,str) or not model: return self.send_json(400,{"error":{"message":"model is required","type":"request_error"}})
            provider,upstream_model=select_provider(model)
            if not upstream_model: return self.send_json(400,{"error":{"message":"provider model is required","type":"request_error"}})
            if provider=="ollama":
                data=request_json(OLLAMA_URL+"/api/chat",ollama_payload(payload,upstream_model))
                return self.send_json(200,ollama_to_openai(data,model))
            forwarded=dict(payload); forwarded["model"]=upstream_model
            return self.send_json(200,request_json(VLLM_URL+"/v1/chat/completions",forwarded))
        except urllib.error.HTTPError as exc:
            return self.send_json(502,{"error":{"message":"upstream HTTP error","type":"upstream_error","status":exc.code}})
        except (ValueError,json.JSONDecodeError) as exc:
            return self.send_json(400,{"error":{"message":str(exc),"type":"request_error"}})
        except Exception as exc:
            return self.send_json(502,{"error":{"message":"upstream unavailable","type":"upstream_error","detail":type(exc).__name__}})
    def log_message(self,fmt,*args): print("[gateway] "+(fmt%args))

def main():
    if HOST not in ("127.0.0.1","localhost","::1") and not ALLOW_REMOTE:
        raise SystemExit("Refusing non-loopback bind; set HF_SERVING_ALLOW_REMOTE=1 deliberately")
    httpd=ThreadingHTTPServer((HOST,PORT),Handler)
    print("HeavenzFire model gateway listening on http://%s:%s"%(HOST,PORT))
    try: httpd.serve_forever()
    except KeyboardInterrupt: pass
    finally: httpd.server_close()
if __name__=="__main__": main()
