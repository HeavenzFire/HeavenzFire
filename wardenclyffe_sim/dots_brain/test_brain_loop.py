import json, tempfile, unittest
from pathlib import Path
from brain_loop import (smallest_model, Ledger, validate_packet, safe_target,
 allow_command, ALLOWED, extract_plan, validate_plan, compile_plan, make_prompt, h, canonical)
class BrainLoopTests(unittest.TestCase):
 def test_smallest_installed_model(self):
  self.assertEqual(smallest_model([{"name":"qwen2.5:7b","size":900},{"name":"qwen2.5:0.5b","size":50},{"name":"llama","size":1}]),"qwen2.5:0.5b")
  self.assertIsNone(smallest_model([{"name":"llama","size":1}]))
 def test_only_real_inference_record_increments_counter(self):
  with tempfile.TemporaryDirectory() as d:
   ledger=Ledger(Path(d)/"ledger.json");self.assertEqual(ledger.data["total_inferences"],0)
   ledger.add("ollama_ci_surrogate","qwen2.5:0.5b","prompt","actual response",1,"task",None,None,{"eval_count":8,"wall_duration_ms":2.5},worker_id="dots-worker-1")
   self.assertEqual(ledger.data["ollama_ci_surrogate_inferences"],1);self.assertEqual(ledger.data["total_inferences"],1)
   lines=ledger.jsonl_path.read_text(encoding="utf-8").splitlines()
   record=json.loads(lines[-1])
   self.assertEqual(record["worker_id"],"dots-worker-1")
   self.assertEqual(record["phase"],"initial")
   self.assertEqual(record["model"],"qwen2.5:0.5b")
   self.assertEqual(record["prompt_length"],len(b"prompt"))
   self.assertEqual(record["response_length"],len(b"actual response"))
   self.assertEqual(record["latency_ms"],2.5)
   self.assertEqual(record["prompt_sha256"],h("prompt"))
   self.assertEqual(record["response_sha256"],h("actual response"))
   self.assertTrue(record["timestamp"])
   self.assertNotIn("actual response",ledger.jsonl_path.read_text(encoding="utf-8"))
 def test_append_only_refinement_and_more_than_four_inferences(self):
  with tempfile.TemporaryDirectory() as d:
   ledger_path=Path(d)/"ledger.json"
   for worker_index in range(1,4):
    for phase in ("initial","refinement"):
     ledger=Ledger(ledger_path)
     iteration=1 if phase=="initial" else 2
     prompt=f"{worker_index}-{phase}-prompt"
     response=f"{worker_index}-{phase}-response"
     ledger.add("ollama_ci_surrogate","qwen2.5:0.5b",prompt,response,iteration,
                f"task-{worker_index}",None,None,{"eval_count":8,"wall_duration_ms":1.0},
                phase=phase,worker_id=f"dots-worker-{worker_index}")
   ledger=Ledger(ledger_path)
   lines=ledger.jsonl_path.read_text(encoding="utf-8").splitlines()
   records=[json.loads(line) for line in lines]
   self.assertEqual(len(records),6)
   self.assertEqual(ledger.data["total_inferences"],6)
   self.assertGreater(len(records),4)
   for index,record in enumerate(records,1):
    self.assertEqual(record["sequence"],index)
   for worker_index in range(1,4):
    worker_records=[record for record in records if record["worker_id"]==f"dots-worker-{worker_index}"]
    self.assertEqual({record["phase"] for record in worker_records},{"initial","refinement"})
 def test_gpt_packet_provenance_hash(self):
  p={"schema":"heavenzfire.dots.gpt-task.v1","task_id":"t","goal":"g","constraints":[],"acceptance":[],"provenance":{"author_thread":"GPT-6-thread","model":"GPT-6","inference_id":"thread"}}
  p["provenance_sha256"]=h(canonical(p));validate_packet(p);p["goal"]="tampered"
  with self.assertRaises(ValueError):validate_packet(p)
 def test_path_jail_rejects_escape(self):
  with tempfile.TemporaryDirectory() as d:
   safe_target(Path(d),"generated_queue_policy.py")
   for bad in ("../escape.py","/tmp/escape.py","other.py"):
    with self.assertRaises(ValueError):safe_target(Path(d),bad)
 def test_allowlist_rejects_arbitrary_command(self):
  self.assertTrue(allow_command(ALLOWED));self.assertFalse(allow_command(["bash","-c","echo unsafe"]))
 def test_plan_validation_and_generated_code(self):
  p={"fields":["id","status"]}
  source1=compile_plan(validate_plan(p,1));compile(source1,"generated.py","exec")
  p2={"fields":["id","status","priority"]}
  source2=compile_plan(validate_plan(p2,2));compile(source2,"generated.py","exec")
  self.assertNotEqual(source1,source2);self.assertIn("priority",source2);self.assertIn("raise TypeError",source2)
  with self.assertRaises(ValueError):validate_plan(p,2)
 def test_refinement_prompt_carries_real_failure(self):
  q=make_prompt({"goal":"normalize queue","acceptance":["tests pass"]},2,None,"AssertionError: expected ready",2)
  self.assertIn("AssertionError: expected ready",q);self.assertIn("priority",q)
 def test_model_output_is_data_only_and_compiler_owns_generated_source(self):
  model_output={"fields":["id","status"],"source":"import os; os.system(\"unsafe\")"}
  plan=validate_plan(model_output,1)
  source=compile_plan(plan)
  self.assertTrue(source.startswith("def normalize_queue_item"))
  self.assertNotIn("os.system",source)
  self.assertNotIn("import os",source)
  self.assertNotIn("source",source)
  compile(source,"generated_queue_policy.py","exec")
if __name__=="__main__":unittest.main()
