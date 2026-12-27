import argparse,hashlib,json,os,shutil,subprocess,sys,tempfile,time,urllib.request
from pathlib import Path
from datetime import datetime,timezone
ROOT=Path(__file__).resolve().parents[2]; TARGET="generated_queue_policy.py"; ALLOWED=(sys.executable,"-m","unittest","-v","test_generated")
def h(x): return hashlib.sha256(x if isinstance(x,bytes) else str(x).encode()).hexdigest()
def canon(x): return json.dumps(x,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()
def smallest_model(tags):
 c=[(x["size"],x.get("name") or x.get("model")) for x in tags if isinstance(x.get("size"),int) and (x.get("name") or x.get("model","")).startswith(("heavenzfire","qwen"))]
 return min(c)[1] if c else None
def packet_ok(p):
 if p.get("schema")!="heavenzfire.dots.gpt-task.v1" or p.get("provenance",{}).get("author_thread")!="GPT-6-thread": raise ValueError("packet_invalid")
 if p.get("provenance_sha256")!=h(canon({k:v for k,v in p.items() if k!="provenance_sha256"})): raise ValueError("packet_hash_invalid")
 return p
def jail(w,r):
 if r!=TARGET or Path(r).is_absolute() or ".." in Path(r).parts: raise ValueError("path_jail_rejected")
 t=(w.resolve()/r).resolve()
 if t.parent!=w.resolve(): raise ValueError("path_jail_rejected")
 return t
def api(base,path,payload=None):
 q=urllib.request.Request(base.rstrip("/")+"/"+path,data=None if payload is None else json.dumps(payload).encode(),headers={"Content-Type":"application/json"})
 with urllib.request.urlopen(q,timeout=90) as r:return json.loads(r.read())
class Ledger:
 def __init__(self,p):
  self.p=Path(p);self.p.parent.mkdir(parents=True,exist_ok=True)
  self.d=json.loads(self.p.read_text()) if self.p.exists() else {"ollama_local_inferences":0,"ollama_ci_surrogate_inferences":0,"gpt_thread_inferences":0,"total_inferences":0,"entries":[]}
 def add(self,b,m,p,r,i,t,before,after,metrics=None):
  k={"ollama_local":"ollama_local_inferences","ollama_ci_surrogate":"ollama_ci_surrogate_inferences","gpt_thread":"gpt_thread_inferences"}[b];self.d[k]+=1;self.d["total_inferences"]+=1
  self.d["entries"].append({"timestamp":datetime.now(timezone.utc).isoformat(),"brain":b,"model":m,"prompt_sha256":h(p),"response_sha256":h(r),"metrics":metrics or {},"iteration":i,"task":t,"test_result_before":before,"test_result_after":after});self.flush()
 def flush(self):self.p.write_text(json.dumps(self.d,indent=2)+"\n")
def testfile(stage):
 extra='\n def test_priority(self):\n  self.assertEqual(normalize_queue_item({})["priority"],"normal")\n  self.assertEqual(normalize_queue_item({"priority":"HIGH"})["priority"],"high")\n' if stage>1 else ""
 return 'import importlib.util,os,unittest\ns=importlib.util.spec_from_file_location("g",os.environ["DOTS_FILE"]);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);normalize_queue_item=m.normalize_queue_item\nclass T(unittest.TestCase):\n def test_fields(self):\n  r=normalize_queue_item({"id":42,"status":"READY"});self.assertEqual(r["id"],"42");self.assertEqual(r["status"],"ready")\n def test_defaults(self):\n  r=normalize_queue_item({});self.assertEqual(r["id"],"");self.assertEqual(r["status"],"queued")\n def test_reject(self):\n  with self.assertRaises((TypeError,ValueError)):normalize_queue_item(None)\n'+extra
def make_prompt(p,i,src,failure,stage):
 feature='Also lowercase priority, default normal.' if stage>=2 else ''
 return 'Return ONLY Python source defining normalize_queue_item(item). Reject non-mappings. id string default empty, status lowercase default queued. '+feature+' No imports, filesystem, network, subprocess, eval, exec, shell, or dynamic imports. Task '+p['goal']+' acceptance '+json.dumps(p['acceptance'])+' current source '+src+' actual test failure '+failure
def allow_command(command): return tuple(command)==ALLOWED
def extract_source(content):
 lines=content.strip().splitlines()
 if lines and lines[0].strip().startswith(chr(96)*3):
  lines=lines[1:]
  if lines and lines[-1].strip().startswith(chr(96)*3):lines=lines[:-1]
 return '\\n'.join(lines).strip()+'\\n'
def extract_source(content):
 lines=content.strip().splitlines()
 if lines and lines[0].strip().startswith(chr(96)*3):
  lines=lines[1:]
  if lines and lines[-1].strip().startswith(chr(96)*3):lines=lines[:-1]
 return '\\n'.join(lines).strip()+'\\n'
def main():
 a=argparse.ArgumentParser();a.add_argument("--mode",choices=["local","ci-surrogate"],default="local");a.add_argument("--ollama-url",default=os.getenv("OLLAMA_HOST","http://127.0.0.1:11434"));a.add_argument("--packet",default=str(ROOT/"wardenclyffe_sim/dots_brain/gpt-task-packet.json"));a.add_argument("--ledger",default=str(ROOT/".dots-brain/inference-ledger.json"));a.add_argument("--out",default=str(ROOT/"dots-brain-evidence"));z=a.parse_args()
 p=packet_ok(json.loads(Path(z.packet).read_text()));out=Path(z.out);out.mkdir(parents=True,exist_ok=True);L=Ledger(z.ledger)
 if not any(e["brain"]=="gpt_thread" and e["task"]==p["task_id"] for e in L.d["entries"]):L.add("gpt_thread",p["provenance"]["model"],canon(p),p["provenance_sha256"],0,p["task_id"],None,None)
 if z.mode=="ci-surrogate":
  tags=api(z.ollama_url,"api/tags").get("models",[]);model=smallest_model([x for x in tags if (x.get("name") or x.get("model","")).startswith("qwen")])
  if not model:raise RuntimeError("ci_qwen_surrogate_not_installed")
  brain="ollama_ci_surrogate"
 else:
  model=smallest_model(api(z.ollama_url,"api/tags").get("models",[]))
  if not model:raise RuntimeError("no_installed_heavenzfire_or_qwen_model_tag")
  brain="ollama_local"
 w=Path(tempfile.mkdtemp(prefix="dots-brain-")).resolve();target=jail(w,TARGET);src="";failure="";before=None;hist=[]
 try:
  for i in range(1,4):
   stage=1 if i==1 else 2
   prompt=make_prompt(p,i,src,failure,stage)
   start=time.monotonic();res=api(z.ollama_url,"api/chat",{"model":model,"messages":[{"role":"user","content":prompt}],"stream":False,"options":{"temperature":0.1,"num_predict":1200}})
   content=res.get("message",{}).get("content","")
   if not content.strip():raise RuntimeError("ollama_empty_response")
   metrics={k:res.get(k) for k in ("total_duration","prompt_eval_count","eval_count")};metrics["wall_duration_ms"]=round((time.monotonic()-start)*1000,3)
   L.add(brain,model,prompt,content,i,p["task_id"],before,None,metrics)
   src=content.strip()+"\n"
   reject=None
   if not src.startswith("def normalize_queue_item"):reject="model_output_missing_required_function"
   elif any(x in src for x in ("subprocess.","os.system(","eval(","exec(","__import__(")):reject="model_output_contains_forbidden_execution_primitive"
   if reject:
    L.d["entries"][-1]["test_result_after"]={"passed":False,"rejected_before_execution":reject};L.flush()
    hist.append({"iteration":i,"brain":brain,"model":model,"artifact_sha256":h(src),"test_passed":False,"rejection":reject})
    before={"passed":False,"rejection":reject};failure=reject+"; previous model output was rejected before execution. Return valid safe source only.";continue
   target.write_text(src);(w/"test_generated.py").write_text(testfile(stage))
   if not allow_command(ALLOWED):raise ValueError("command_allowlist_invalid")
   try:r=subprocess.run(ALLOWED,cwd=w,env=dict(os.environ,DOTS_FILE=str(target)),text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=90,shell=False);t={"passed":r.returncode==0,"exit_code":r.returncode,"output":r.stdout}
   except subprocess.TimeoutExpired as e:t={"passed":False,"exit_code":None,"output":str(e)}
   (out/("test-output-iteration-"+str(i)+".txt")).write_text(t["output"]);L.d["entries"][-1]["test_result_after"]={"passed":t["passed"],"exit_code":t["exit_code"]};L.flush()
   hist.append({"iteration":i,"brain":brain,"model":model,"artifact_sha256":h(src),"test_passed":t["passed"],"exit_code":t["exit_code"]});before={"passed":t["passed"],"exit_code":t["exit_code"]}
   if t["passed"] and i>=2:break
   failure="" if t["passed"] else t["output"]
  if len(hist)<2 or not before["passed"]:raise RuntimeError("brain_loop_acceptance_not_met")
  (out/"generated_queue_policy.py").write_text(src);(out/"loop-result.json").write_text(json.dumps({"status":"PASS","mode":z.mode,"brain":brain,"model":model,"iterations":hist,"artifact_sha256":h(src),"tests":before},indent=2))
 finally:
  shutil.rmtree(w,ignore_errors=True);L.flush()
  print("INFERENCE_LEDGER_COUNTS="+json.dumps({k:L.d[k] for k in ("ollama_local_inferences","ollama_ci_surrogate_inferences","gpt_thread_inferences","total_inferences")}))
 print(json.dumps({"status":"PASS","model":model,"brain":brain,"iterations":hist,"counts":{k:L.d[k] for k in ("ollama_local_inferences","ollama_ci_surrogate_inferences","gpt_thread_inferences","total_inferences")}},indent=2))
if __name__=="__main__":main()
