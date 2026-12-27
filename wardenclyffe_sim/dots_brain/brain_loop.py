import argparse,hashlib,json,os,shutil,subprocess,sys,tempfile,time,urllib.request
from datetime import datetime,timezone
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
TARGET="generated_queue_policy.py"
ALLOWED=(sys.executable,"-m","unittest","-v","test_generated")
FIELD_ORDER=("id","status","priority")

def h(value):
 return hashlib.sha256(value if isinstance(value,bytes) else str(value).encode()).hexdigest()
def canonical(value):
 return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()
def smallest_model(tags,prefixes=("heavenzfire","qwen")):
 candidates=[]
 for item in tags:
  name=item.get("name") or item.get("model") or ""
  size=item.get("size")
  if isinstance(name,str) and name.startswith(prefixes) and isinstance(size,int) and size>=0:
   candidates.append((size,name))
 return min(candidates)[1] if candidates else None
def validate_packet(packet):
 if not isinstance(packet,dict) or packet.get("schema")!="heavenzfire.dots.gpt-task.v1":
  raise ValueError("packet_schema_invalid")
 provenance=packet.get("provenance",{})
 if provenance.get("author_thread")!="GPT-6-thread" or not provenance.get("inference_id"):
  raise ValueError("packet_provenance_invalid")
 expected=h(canonical({k:v for k,v in packet.items() if k!="provenance_sha256"}))
 if packet.get("provenance_sha256")!=expected:
  raise ValueError("packet_provenance_hash_mismatch")
 if not isinstance(packet.get("constraints"),list) or not isinstance(packet.get("acceptance"),list):
  raise ValueError("packet_constraints_invalid")
 return packet
def safe_target(workspace,relative):
 if relative!=TARGET or Path(relative).is_absolute() or ".." in Path(relative).parts:
  raise ValueError("path_jail_rejected")
 base=workspace.resolve()
 target=(base/relative).resolve()
 if target.parent!=base:
  raise ValueError("path_jail_rejected")
 return target
def allow_command(command):
 return tuple(command)==ALLOWED
def extract_plan(content):
 start=content.find("{")
 if start<0:
  raise ValueError("model_plan_json_missing")
 try:
  plan,_=json.JSONDecoder().raw_decode(content[start:])
 except json.JSONDecodeError as exc:
  raise ValueError("model_plan_json_invalid:"+str(exc))
 if not isinstance(plan,dict):
  raise ValueError("model_plan_not_object")
 return plan
def validate_plan(plan,stage):
 required=["id","status"]+(["priority"] if stage>=2 else [])
 fields=plan.get("fields")
 if not isinstance(fields,list) or set(fields)!=set(required) or len(fields)!=len(required):
  raise ValueError("plan_fields_mismatch:"+",".join(required))
 return plan
def compile_plan(plan):
 fields=plan["fields"]
 defaults={"id":"","status":"queued","priority":"normal"}
 transforms={"id":"string","status":"lowercase","priority":"lowercase"}
 lines=["def normalize_queue_item(item):","    if not isinstance(item, dict):","        raise TypeError('item must be a mapping')","    return {"]
 for key in FIELD_ORDER:
  if key not in fields: continue
  expression="str(item.get("+repr(key)+", "+json.dumps(defaults[key])+"))"
  if transforms[key]=="lowercase": expression+=".lower()"
  lines.append("        "+repr(key)+": "+expression+",")
 lines.extend(["    }",""])
 return "\n".join(lines)
def make_prompt(packet,iteration,previous_plan,failure,stage):
 desired='["id","status"]'
 if stage>=2: desired='["id","status","priority"]'
 return (
  "Return exactly one JSON object and no markdown. The complete output must be {\"fields\":"+desired+"}. "
  "The fields value must be a JSON array of strings, not an object. Do not add properties, values, or explanations. "
  "The Dot compiler applies the approved field transformations and safe defaults and generates the Python module. "
  "Task: "+packet["goal"]+". Iteration: "+str(iteration)+". "
  "Previous plan: "+json.dumps(previous_plan or {})+". "
  "Actual preceding test/rejection output: "+(failure or "<none>")+". "
  "Return only the exact JSON object now."
 )
def api(base,path,payload=None):
 request=urllib.request.Request(base.rstrip("/")+"/"+path,
  data=None if payload is None else json.dumps(payload).encode(),
  headers={"Content-Type":"application/json"})
 with urllib.request.urlopen(request,timeout=90) as response:
  return json.loads(response.read())
class Ledger:
 def __init__(self,path):
  self.path=Path(path);self.path.parent.mkdir(parents=True,exist_ok=True)
  self.jsonl_path=self.path.with_suffix(".jsonl") if self.path.suffix.lower()==".json" else self.path
  self.sequence=0
  self.previous_hash="0"*64
  if self.jsonl_path.exists():
   for line in self.jsonl_path.read_text(encoding="utf-8").splitlines():
    if not line: continue
    record=json.loads(line)
    unsigned={k:v for k,v in record.items() if k!="record_hash"}
    if record.get("sequence")!=self.sequence+1 or record.get("previous_hash")!=self.previous_hash:
     raise RuntimeError("inference_ledger_integrity_failure")
    if h(canonical(unsigned))!=record.get("record_hash"):
     raise RuntimeError("inference_ledger_integrity_failure")
    self.sequence=record["sequence"];self.previous_hash=record["record_hash"]
  self.data=json.loads(self.path.read_text()) if self.path.exists() else {
   "schema":"heavenzfire.dots.inference-ledger.v1",
   "run_id":os.getenv("GITHUB_RUN_ID","local"),
   "ollama_local_inferences":0,"ollama_ci_surrogate_inferences":0,
   "gpt_thread_inferences":0,"total_inferences":0,"entries":[]}
 def add(self,brain,model,prompt,response,iteration,task,before,after,metrics=None,phase=None,worker_id=None):
  key={"ollama_local":"ollama_local_inferences",
       "ollama_ci_surrogate":"ollama_ci_surrogate_inferences",
       "gpt_thread":"gpt_thread_inferences"}[brain]
  self.data[key]+=1
  self.data["total_inferences"]+=1
  self.data["entries"].append({
   "timestamp":datetime.now(timezone.utc).isoformat(),"run_id":self.data["run_id"],
   "brain":brain,"model":model,"prompt_sha256":h(prompt),"response_sha256":h(response),
   "metrics":metrics or {},"iteration":iteration,"task":task,
   "test_result_before":before,"test_result_after":after})
  if brain!="gpt_thread":
   timestamp=datetime.now(timezone.utc).isoformat()
   unsigned={
    "sequence":self.sequence+1,"timestamp":timestamp,
    "worker_id":worker_id or os.getenv("DOTS_WORKER_ID","dots-brain-loop"),
    "model":model,"phase":phase or ("refinement" if iteration>1 else "initial"),
    "task_id":task,"prompt_sha256":h(prompt),"prompt_length":len(str(prompt).encode("utf-8")),
    "response_sha256":h(response),"response_length":len(str(response).encode("utf-8")),
    "latency_ms":(metrics or {}).get("wall_duration_ms"),"previous_hash":self.previous_hash}
   record=dict(unsigned)
   record["record_hash"]=h(canonical(unsigned))
   with self.jsonl_path.open("a",encoding="utf-8") as stream:
    stream.write(json.dumps(record,sort_keys=True,separators=(",",":"))+"\n");stream.flush();os.fsync(stream.fileno())
   self.sequence=record["sequence"];self.previous_hash=record["record_hash"]
  self.flush()
 def flush(self):
  self.path.write_text(json.dumps(self.data,indent=2)+"\n")
def generated_tests(stage):
 priority="""
    def test_priority(self):
        self.assertEqual(normalize_queue_item({})["priority"], "normal")
        self.assertEqual(normalize_queue_item({"priority": "HIGH"})["priority"], "high")
""" if stage>=2 else ""
 return """import importlib.util, os, unittest
spec=importlib.util.spec_from_file_location("generated_policy",os.environ["DOTS_GENERATED_FILE"])
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
normalize_queue_item=module.normalize_queue_item
class GeneratedPolicyTests(unittest.TestCase):
    def test_id_and_status(self):
        result=normalize_queue_item({"id":42,"status":"READY"})
        self.assertEqual(result["id"],"42")
        self.assertEqual(result["status"],"ready")
    def test_defaults(self):
        result=normalize_queue_item({})
        self.assertEqual(result["id"],"")
        self.assertEqual(result["status"],"queued")
    def test_rejects_non_mapping(self):
        with self.assertRaises(TypeError):
            normalize_queue_item(None)
"""+priority
def run_tests(workspace,stage,out,iteration):
 (workspace/"test_generated.py").write_text(generated_tests(stage),encoding="utf-8")
 if not allow_command(ALLOWED):
  raise ValueError("test_command_not_allowlisted")
 try:
  result=subprocess.run(ALLOWED,cwd=workspace,
   env=dict(os.environ,DOTS_GENERATED_FILE=str(workspace/TARGET)),
   text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
   timeout=90,shell=False,check=False)
  outcome={"passed":result.returncode==0,"exit_code":result.returncode,"output":result.stdout}
 except subprocess.TimeoutExpired as exc:
  outcome={"passed":False,"exit_code":None,"output":str(exc)+" TEST_TIMEOUT"}
 (out/("test-output-iteration-"+str(iteration)+".txt")).write_text(outcome["output"],encoding="utf-8")
 return outcome
def main():
 parser=argparse.ArgumentParser()
 parser.add_argument("--mode",choices=("local","ci-surrogate"),default="local")
 parser.add_argument("--ollama-url",default=os.getenv("OLLAMA_HOST","http://127.0.0.1:11434"))
 parser.add_argument("--packet",default=str(ROOT/"wardenclyffe_sim/dots_brain/gpt-task-packet.json"))
 parser.add_argument("--ledger",default=str(ROOT/".dots-brain/inference-ledger.json"))
 parser.add_argument("--out",default=str(ROOT/"dots-brain-evidence"))
 args=parser.parse_args()
 out=Path(args.out);out.mkdir(parents=True,exist_ok=True)
 ledger=Ledger(args.ledger)
 packet=validate_packet(json.loads(Path(args.packet).read_text(encoding="utf-8")))
 if not any(e["brain"]=="gpt_thread" and e["task"]==packet["task_id"] for e in ledger.data["entries"]):
  ledger.add("gpt_thread",packet["provenance"]["model"],canonical(packet),
   packet["provenance_sha256"],0,packet["task_id"],None,None)
 if args.mode=="ci-surrogate":
  tags=api(args.ollama_url,"api/tags").get("models",[])
  model=smallest_model(tags,prefixes=("qwen",))
  if not model: raise RuntimeError("ci_qwen_surrogate_not_installed")
  brain="ollama_ci_surrogate"
 else:
  tags=api(args.ollama_url,"api/tags").get("models",[])
  model=smallest_model(tags)
  if not model: raise RuntimeError("no_installed_heavenzfire_or_qwen_model_tag")
  brain="ollama_local"
 workspace=Path(tempfile.mkdtemp(prefix="dots-brain-")).resolve()
 target=safe_target(workspace,TARGET)
 history=[];previous_plan=None;failure="";before=None
 try:
  for iteration in range(1,4):
   stage=1 if iteration==1 else 2
   prompt=make_prompt(packet,iteration,previous_plan,failure,stage)
   started=time.monotonic()
   response=api(args.ollama_url,"api/chat",{
    "model":model,"messages":[{"role":"user","content":prompt}],
    "stream":False,"options":{"temperature":0.1,"num_predict":700}})
   content=response.get("message",{}).get("content","")
   if not isinstance(content,str) or not content.strip():
    raise RuntimeError("ollama_empty_response")
   metrics={k:response.get(k) for k in ("total_duration","prompt_eval_count","eval_count")}
   metrics["wall_duration_ms"]=round((time.monotonic()-started)*1000,3)
   ledger.add(brain,model,prompt,content,iteration,packet["task_id"],before,None,metrics,
              phase="refinement" if iteration>1 else "initial",
              worker_id=os.getenv("DOTS_WORKER_ID","dots-brain-loop"))
   try:
    plan=validate_plan(extract_plan(content),stage)
    source=compile_plan(plan)
   except ValueError as exc:
    failure="Model plan rejected: "+str(exc)+". Prior response SHA-256: "+h(content)+". Return only the exact valid JSON schema."
    before={"passed":False,"rejected":str(exc)}
    ledger.data["entries"][-1]["test_result_after"]=before;ledger.flush()
    history.append({"iteration":iteration,"model":model,"brain":brain,
     "response_sha256":h(content),"test_passed":False,"rejection":str(exc)})
    continue
   target.write_text(source,encoding="utf-8")
   result=run_tests(workspace,stage,out,iteration)
   before={"passed":result["passed"],"exit_code":result["exit_code"]}
   ledger.data["entries"][-1]["test_result_after"]=before;ledger.flush()
   history.append({"iteration":iteration,"model":model,"brain":brain,
    "plan_sha256":h(canonical(plan)),"artifact_sha256":h(source),
    "test_passed":result["passed"],"exit_code":result["exit_code"]})
   previous_plan=plan
   failure="" if result["passed"] else result["output"]
   if result["passed"] and iteration>=2: break
  if len(history)<2 or not before or not before["passed"]:
   raise RuntimeError("brain_loop_acceptance_not_met")
  final_source=target.read_text(encoding="utf-8")
  (out/"generated_queue_policy.py").write_text(final_source,encoding="utf-8")
  (out/"loop-result.json").write_text(json.dumps({
   "status":"PASS","mode":args.mode,"brain":brain,"model":model,
   "iterations":history,"generated_artifact_sha256":h(final_source),
   "final_test":before},indent=2)+"\n",encoding="utf-8")
 finally:
  shutil.rmtree(workspace,ignore_errors=True);ledger.flush()
  print("INFERENCE_LEDGER_COUNTS="+json.dumps({k:ledger.data[k] for k in
   ("ollama_local_inferences","ollama_ci_surrogate_inferences","gpt_thread_inferences","total_inferences")}))
 print(json.dumps({"status":"PASS","model":model,"brain":brain,"iterations":history,
  "counts":{k:ledger.data[k] for k in
   ("ollama_local_inferences","ollama_ci_surrogate_inferences","gpt_thread_inferences","total_inferences")}},indent=2))
if __name__=="__main__":main()
