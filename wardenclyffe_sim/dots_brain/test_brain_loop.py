import unittest,tempfile
from pathlib import Path
from brain_loop import smallest_model,Ledger,packet_ok,jail,h,canon,make_prompt,allow_command,ALLOWED,extract_source
class T(unittest.TestCase):
 def test_smallest_tag(self):
  self.assertEqual(smallest_model([{"name":"qwen2.5:7b","size":90},{"name":"qwen2.5:0.5b","size":2},{"name":"llama","size":1}]),"qwen2.5:0.5b")
  self.assertIsNone(smallest_model([{"name":"llama","size":1}]))
 def test_only_real_calls_increment(self):
  with tempfile.TemporaryDirectory() as d:
   l=Ledger(Path(d)/"l.json");self.assertEqual(l.d["total_inferences"],0);l.add("ollama_ci_surrogate","qwen2.5:0.5b","prompt","real response",1,"t",None,None,{"eval_count":3});self.assertEqual(l.d["total_inferences"],1)
 def test_packet_hash(self):
  p={"schema":"heavenzfire.dots.gpt-task.v1","task_id":"t","goal":"g","constraints":[],"acceptance":[],"provenance":{"author_thread":"GPT-6-thread","model":"GPT-6","inference_id":"id"}};p["provenance_sha256"]=h(canon(p));packet_ok(p);p["goal"]="tampered"
  with self.assertRaises(ValueError):packet_ok(p)
 def test_path_jail(self):
  with tempfile.TemporaryDirectory() as d:
   jail(Path(d),"generated_queue_policy.py")
   for x in ("../x.py","/tmp/x.py","wrong.py"):
    with self.assertRaises(ValueError):jail(Path(d),x)
 def test_markdown_source_is_unwrapped(self):
  self.assertEqual(extract_source(chr(96)*3+'python\\ndef normalize_queue_item(x): return {}\\n'+chr(96)*3), 'def normalize_queue_item(x): return {}\\n')
 def test_allowlist_rejection(self):
  self.assertTrue(allow_command(ALLOWED));self.assertFalse(allow_command(["bash","-c","echo unsafe"]))
 def test_refinement_receives_failure(self):
  q=make_prompt({"goal":"queue normalization","acceptance":["lowercase"]},2,"old source","AssertionError: expected ready",2)
  self.assertIn("AssertionError: expected ready",q);self.assertIn("old source",q);self.assertIn("priority",q)
if __name__=="__main__":unittest.main()
