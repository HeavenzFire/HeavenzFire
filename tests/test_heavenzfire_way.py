import hashlib,json,tempfile,threading,unittest,sqlite3
from pathlib import Path
from security.heavenzfire_way import MemoryCheckpoint,SQLiteReplayStore,ReplayError,LifeFirstEvidence,evaluate_life_first
from security.heavenzfire_way.policy import Decision
from security.complete_system_proof.gate import Gate,Evidence
from security.heavenzfire_way.coordinator import CoordinatedGate
DIGEST="a"*64;NOW=1800000000.0
class TestAttestor:
 def __call__(self,evidence):return evidence.attestation_ref=="fixture"
def evidence(nonce="n-1"):
 payload={"subject":"worker-a","action":"read"}
 raw=json.dumps(payload,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
 return Evidence("1.0","worker-a","read",payload,hashlib.sha256(raw).hexdigest(),nonce,1,NOW-1,NOW+30,"fixture")
class HeavenzFireWayTests(unittest.TestCase):
 def test_sqlite_replay_store_survives_reopen_and_rejects_nonce_replay(self):
  with tempfile.TemporaryDirectory() as f:
   cp=MemoryCheckpoint();p=Path(f)/"state.db";SQLiteReplayStore(p,cp).consume("nonce-1",1,DIGEST)
   with self.assertRaises(ReplayError):SQLiteReplayStore(p,cp).consume("nonce-1",2,DIGEST)
 def test_sequence_gap_abstains_as_store_error(self):
  with tempfile.TemporaryDirectory() as f:
   with self.assertRaisesRegex(ReplayError,"sequence"):SQLiteReplayStore(Path(f)/"s.db",MemoryCheckpoint()).consume("n",2,DIGEST)
 def test_checkpoint_rollback_mismatch_fails_closed(self):
  with tempfile.TemporaryDirectory() as f:
   cp=MemoryCheckpoint();s=SQLiteReplayStore(Path(f)/"s.db",cp);s.consume("n",1,DIGEST);cp.head="0"*64
   with self.assertRaisesRegex(ReplayError,"checkpoint"):s.verify_checkpoint()
 def test_chain_mutation_fails_closed(self):
  with tempfile.TemporaryDirectory() as f:
   p=Path(f)/"s.db";cp=MemoryCheckpoint();SQLiteReplayStore(p,cp).consume("n",1,DIGEST)
   with sqlite3.connect(p) as db:db.execute("UPDATE events SET evidence_sha256=?",("b"*64,))
   with self.assertRaisesRegex(ReplayError,"chain"):SQLiteReplayStore(p,cp)
 def test_outbox_is_hash_bound_and_claimed_once(self):
  with tempfile.TemporaryDirectory() as f:
   s=SQLiteReplayStore(Path(f)/"s.db",MemoryCheckpoint());s.enqueue("cmd",DIGEST,"b"*64)
   self.assertFalse(s.claim("cmd","wrong","b"*64));self.assertTrue(s.claim("cmd",DIGEST,"b"*64))
   self.assertFalse(s.claim("cmd",DIGEST,"b"*64))
 def test_concurrent_duplicate_nonce_commits_once(self):
  with tempfile.TemporaryDirectory() as f:
   cp=MemoryCheckpoint();s=SQLiteReplayStore(Path(f)/"s.db",cp);barrier=threading.Barrier(8);results=[]
   def run():
    barrier.wait()
    try:s.consume("same",1,DIGEST);results.append("commit")
    except ReplayError:results.append("reject")
   ts=[threading.Thread(target=run) for _ in range(8)]
   [t.start() for t in ts];[t.join() for t in ts]
   self.assertEqual(results.count("commit"),1);self.assertEqual(results.count("reject"),7)
 def test_life_first_denies_imminent_harm_even_under_revenue_pressure(self):
  self.assertIs(evaluate_life_first(LifeFirstEvidence(True,True,True,True,True,True)),Decision.DENY)
 def test_life_first_abstains_on_missing_dignity_or_consent_evidence(self):
  self.assertIs(evaluate_life_first(LifeFirstEvidence(False,None,True,True,True)),Decision.ABSTAIN)
 def test_life_first_denies_nonconsensual_or_extractive_purpose(self):
  self.assertIs(evaluate_life_first(LifeFirstEvidence(False,True,False,True,True)),Decision.DENY)
  self.assertIs(evaluate_life_first(LifeFirstEvidence(False,True,True,False,True)),Decision.DENY)
 def test_life_first_denies_dignity_or_telemetry_violation(self):
  self.assertIs(evaluate_life_first(LifeFirstEvidence(False,False,True,True,True)),Decision.DENY)
  self.assertIs(evaluate_life_first(LifeFirstEvidence(False,True,True,True,False)),Decision.DENY)
 def test_life_first_allows_only_complete_positive_evidence(self):
  self.assertIs(evaluate_life_first(LifeFirstEvidence(False,True,True,True,True)),Decision.ALLOW)
 def test_coordinator_enqueues_only_gate_allow(self):
  with tempfile.TemporaryDirectory() as f:
   gate=Gate(Path(f)/"gate.jsonl",TestAttestor(),clock=lambda:NOW);store=SQLiteReplayStore(Path(f)/"r.db",MemoryCheckpoint())
   result=CoordinatedGate(gate,store).authorize_and_enqueue(evidence(),"worker-a","read","command-1",LifeFirstEvidence(False,True,True,True,True))
   self.assertEqual(result.decision,1);self.assertTrue(store.claim("command-1",result.evidence_sha256,store.verify_checkpoint()))
 def test_coordinator_life_first_denial_precedes_valid_proof(self):
  with tempfile.TemporaryDirectory() as f:
   gate=Gate(Path(f)/"gate.jsonl",TestAttestor(),clock=lambda:NOW);store=SQLiteReplayStore(Path(f)/"r.db",MemoryCheckpoint())
   life=LifeFirstEvidence(True,True,True,True,True)
   result=CoordinatedGate(gate,store).authorize_and_enqueue(evidence(),"worker-a","read","command-1",life)
   self.assertEqual(result.decision,-1)
   self.assertFalse(store.claim("command-1",DIGEST,"x"*64))
 def test_coordinator_does_not_enqueue_abstain(self):
  with tempfile.TemporaryDirectory() as f:
   gate=Gate(Path(f)/"gate.jsonl",None,clock=lambda:NOW);store=SQLiteReplayStore(Path(f)/"r.db",MemoryCheckpoint())
   result=CoordinatedGate(gate,store).authorize_and_enqueue(evidence(),"worker-a","read","command-1",LifeFirstEvidence(False,True,True,True,True))
   self.assertEqual(result.decision,0);self.assertFalse(store.claim("command-1",DIGEST,"x"*64))

 def test_executor_never_calls_adapter_without_exact_allow(self):
  from security.heavenzfire_way.gated_executor import GatedExecutor
  class Adapter:
   def __init__(self): self.calls=0
   def apply_once(self,**kwargs): self.calls+=1;return "committed"
  with tempfile.TemporaryDirectory() as f:
   gate=Gate(Path(f)/"g.jsonl",None,clock=lambda:NOW);store=SQLiteReplayStore(Path(f)/"r.db",MemoryCheckpoint())
   adapter=Adapter();executor=GatedExecutor(CoordinatedGate(gate,store),store)
   result=executor.execute(evidence(),"worker-a","read","cmd",LifeFirstEvidence(False,True,True,True,True),adapter,{"op":"fixture"})
   self.assertEqual(result[0],0);self.assertEqual(adapter.calls,0)
 def test_executor_binds_side_effect_to_verified_decision(self):
  from security.heavenzfire_way.gated_executor import GatedExecutor
  class Adapter:
   def __init__(self): self.calls=[]
   def apply_once(self,**kwargs): self.calls.append(kwargs);return "committed"
  with tempfile.TemporaryDirectory() as f:
   gate=Gate(Path(f)/"g.jsonl",TestAttestor(),clock=lambda:NOW);store=SQLiteReplayStore(Path(f)/"r.db",MemoryCheckpoint())
   adapter=Adapter();executor=GatedExecutor(CoordinatedGate(gate,store),store)
   result=executor.execute(evidence(),"worker-a","read","cmd",LifeFirstEvidence(False,True,True,True,True),adapter,{"op":"fixture"})
   self.assertEqual(result[0],1);self.assertEqual(len(adapter.calls),1)
   self.assertTrue(adapter.calls[0]["evidence_sha256"]);self.assertTrue(adapter.calls[0]["decision_hash"])

if __name__=="__main__":unittest.main()
