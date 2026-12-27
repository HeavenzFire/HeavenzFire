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
   ledger.add("ollama_ci_surrogate","qwen2.5:0.5b","prompt","actual response",1,"task",None,None,{"eval_count":8})
   self.assertEqual(ledger.data["ollama_ci_surrogate_inferences"],1);self.assertEqual(ledger.data["total_inferences"],1)
   lines=ledger.jsonl_path.read_text(encoding="utf-8").splitlines()
   record=json.loads(lines[-1])
   self.assertEqual(record["worker_id"],"dots-brain-loop")
   self.assertIn("prompt_sha256",record);self.assertIn("response_sha256",record)
   self.assertNotIn("actual response",ledger.jsonl_path.read_text(encoding="utf-8"))
 def test_append_only_refinement_and_more_than_four_inferences(self):
  with tempfile.TemporaryDirectory() as d:
   ledger=Ledger(Path(d)/"ledger.json")
   for index in range(6):
    ledger.add("ollama_ci_surrogate","qwen2.5:0.5b","prompt-"+str(index),"response-"+str(index),
               1 if index==0 else 2,"task-"+str(index),None,None,
               {"eval_count":8,"wall_duration_ms":1.0},worker_id="dots-worker-"+str(index+1))
   lines=ledger.jsonl_path.read_text(encoding="utf-8").splitlines()
   records=[json.loads(line) for line in lines]
   self.assertEqual(len(records),6)
   self.assertEqual(ledger.data["total_inferences"],6)
   self.assertGreater(len(records),4)
   for index,record in enumerate(records,1):
    self.assertEqual(record["sequence"],index)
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
if __name__=="__main__":unittest.main()
