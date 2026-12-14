#!/usr/bin/env python3
"""Repeatable live smoke evaluation for a running local gateway."""
import argparse,json,time,urllib.error,urllib.request

def call(base,path,payload=None,timeout=30):
    data=None if payload is None else json.dumps(payload).encode()
    req=urllib.request.Request(base+path,data=data,headers={"Content-Type":"application/json"} if data is not None else {})
    start=time.monotonic()
    try:
        with urllib.request.urlopen(req,timeout=timeout) as r: return r.status,json.loads(r.read()),(time.monotonic()-start)*1000
    except urllib.error.HTTPError as e: return e.code,{"error":e.read().decode(errors="replace")},(time.monotonic()-start)*1000

def main():
    p=argparse.ArgumentParser(); p.add_argument("--base-url",default="http://127.0.0.1:8765")
    p.add_argument("--model",required=True); p.add_argument("--timeout",type=float,default=30); a=p.parse_args()
    checks=[]
    s,h,t=call(a.base_url,"/healthz",timeout=a.timeout)
    checks.append(("gateway_health",s in (200,503) and "providers" in h,t,h))
    s,m,t=call(a.base_url,"/v1/models",timeout=a.timeout)
    checks.append(("model_discovery",s==200 and isinstance(m.get("data"),list),t,{"model_count":len(m.get("data",[]))}))
    s,r,t=call(a.base_url,"/v1/chat/completions",{"model":a.model,"messages":[{"role":"user","content":"Reply with exactly HF_SERVING_OK"}],"temperature":0,"max_tokens":24},a.timeout)
    choices=r.get("choices",[]); content=choices[0].get("message",{}).get("content","") if choices else ""
    checks.append(("chat_completion",s==200 and isinstance(content,str) and bool(content.strip()),t,{"status":s,"response_nonempty":bool(content.strip())}))
    for name,ok,ms,detail in checks: print(json.dumps({"check":name,"pass":ok,"latency_ms":round(ms,2),"detail":detail}))
    passed=sum(1 for _,ok,_,_ in checks if ok); print(json.dumps({"summary":{"passed":passed,"total":len(checks)}}))
    raise SystemExit(0 if passed==len(checks) else 1)
if __name__=="__main__": main()
