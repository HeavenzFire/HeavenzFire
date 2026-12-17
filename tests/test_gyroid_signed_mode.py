import hashlib,json,tempfile,unittest,math
from pathlib import Path
from security.complete_system_proof.gate import Gate,Evidence
from security.complete_system_proof.signed_mode import Decision,compose,compose_verified,sign_decision,verify_signed_decision,DurableReplayStore,verify_replay_state
from security.complete_system_proof.gyroid_topology import Cell,GyroidTopology,gyroid_level,channel_at,validate_recursive_cells,self_similar_children
from security.pediatric_fap.workflow import PediatricEvidence
from security.pediatric_fap.shared_gate import evaluate_pediatric_shared
from security.heavenzfire_way.signed_coordinator import SignedCellCoordinator,SignedEffectExecutor
NOW=1800000000.0
KEY=b"controlled-test-fixture-key-not-production-000000000000"
def evidence(nonce="nonce-1",seq=1,payload=None):
 payload=payload or {"resource":"fixture","operation":"read"}
 raw=json.dumps(payload,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
 return Evidence("1.0","worker","read",payload,hashlib.sha256(raw).hexdigest(),nonce,seq,NOW-1,NOW+60,"fixture")
def attestor(e):return e.attestation_ref=="fixture"
def rederive(e,now):return Decision.ALLOW if attestor(e) and e.expires_at>now and e.issued_at<=now else Decision.ABSTAIN
def signed(e,decision=1,cell="cell-a",scale=1):
 return sign_decision(decision,"verified_positive_proof" if decision==1 else "policy_result",e,KEY,policy_version="p1",cell_id=cell,scale=scale,decided_at=NOW)
class SignedGyroidTests(unittest.TestCase):
 def test_gyroid_is_periodic_in_each_coordinate(self):
  self.assertAlmostEqual(gyroid_level(.3,.8,1.2),gyroid_level(.3+2*math.pi,.8,1.2),places=10)
  self.assertAlmostEqual(gyroid_level(.3,.8,1.2),gyroid_level(.3,.8+2*math.pi,1.2),places=10)
  self.assertAlmostEqual(gyroid_level(.3,.8,1.2),gyroid_level(.3,.8,1.2+2*math.pi),places=10)
 def test_level_set_partitions_three_operational_bands(self):
  self.assertEqual(channel_at((math.pi/2,0,0)),"authority")
  self.assertEqual(channel_at((3*math.pi/2,0,0)),"evidence")
  self.assertEqual(channel_at((0,0,0)),"execution")
 def test_cross_channel_route_requires_positive_gate(self):
  g=GyroidTopology([Cell("a",(math.pi/2,0,0),0),Cell("b",(3*math.pi/2,0,0),1)],[("a","b")])
  self.assertEqual(g.route("a","b",lambda *_:Decision.ABSTAIN)[0],Decision.ABSTAIN)
  self.assertEqual(g.route("a","b",lambda *_:Decision.ALLOW)[0],Decision.ALLOW)
 def test_cross_channel_verified_denial_blocks_route(self):
  g=GyroidTopology([Cell("a",(math.pi/2,0,0),0),Cell("b",(3*math.pi/2,0,0),1)],[("a","b")])
  self.assertEqual(g.route("a","b",lambda *_:Decision.DENY)[0],Decision.DENY)
 def test_partitioned_node_abstains(self):
  g=GyroidTopology([Cell("a",(0,0,0),0),Cell("b",(0,0,0),1,state="unavailable")],[("a","b")])
  self.assertEqual(g.route("a","b",lambda *_:Decision.ALLOW)[0],Decision.ABSTAIN)
 def test_byzantine_cell_denies(self):
  g=GyroidTopology([Cell("a",(0,0,0),0),Cell("b",(0,0,0),1,state="byzantine")],[("a","b")])
  self.assertEqual(g.route("a","b",lambda *_:Decision.ALLOW)[0],Decision.DENY)
 def test_missing_cell_abstains(self):
  g=GyroidTopology([Cell("a",(0,0,0),0)],[])
  self.assertEqual(g.route("a","missing",lambda *_:1)[0],Decision.ABSTAIN)
 def test_graph_metrics_and_blast_radius(self):
  g=GyroidTopology([Cell("a",(0,0,0),0),Cell("b",(0,0,0),1,role="verifier"),Cell("c",(0,0,0),1,role="independent_verifier"),Cell("d",(0,0,0),2)],[("a","b"),("a","c"),("b","d"),("c","d")])
  m=g.metrics("a");self.assertEqual((m["nodes"],m["edges"],m["reachable_from_root"],m["root_path_diversity"]),(4,4,4,2))
  self.assertEqual(g.independent_path_diversity("a","d"),2)
  self.assertEqual(g.blast_radius("a",1),{"a","b","c"})
 def test_recursive_cells_repeat_same_contract_at_each_scale(self):
  cs=[Cell("root",(0,0,0),0),Cell("service",(0,0,0),1,"root"),Cell("pack",(0,0,0),2,"service")]
  self.assertEqual(validate_recursive_cells(cs),Decision.ALLOW)
 def test_self_similar_recursion_contracts_geometry_by_scale(self):
  root=Cell("root",(0.0,0.0,0.0),0)
  child=self_similar_children(root,[(1.0,0.0,0.0)])[0]
  grand=self_similar_children(child,[(1.0,0.0,0.0)])[0]
  self.assertEqual(child.scale,1);self.assertEqual(grand.scale,2)
  self.assertAlmostEqual(abs(grand.point[0]-child.point[0]),0.25)
  self.assertEqual(validate_recursive_cells([root,child,grand]),Decision.ALLOW)
 def test_missing_recursive_parent_abstains(self):
  self.assertEqual(validate_recursive_cells([Cell("orphan",(0,0,0),1,"missing")]),Decision.ABSTAIN)
 def test_recursive_scale_skip_denies(self):
  self.assertEqual(validate_recursive_cells([Cell("root",(0,0,0),0),Cell("bad",(0,0,0),2,"root")]),Decision.DENY)
 def test_recursive_contract_downgrade_abstains(self):
  self.assertEqual(validate_recursive_cells([Cell("root",(0,0,0),0),Cell("child",(0,0,0),1,"root",gate_version="0")]),Decision.ABSTAIN)
 def test_ternary_composition_exhaustive_27_triples(self):
  import itertools
  out=[compose(v) for v in itertools.product((-1,0,1),repeat=3)]
  self.assertEqual(len(out),27);self.assertEqual(out.count(Decision.ALLOW),1)
  self.assertEqual(out.count(Decision.ABSTAIN),7);self.assertEqual(out.count(Decision.DENY),19)
 def test_empty_or_malformed_composition_abstains(self):
  self.assertEqual(compose([]),Decision.ABSTAIN);self.assertEqual(compose([1,True]),Decision.ABSTAIN)
 def test_signature_binds_evidence_and_cell_identity(self):
  e=evidence();r=signed(e)
  self.assertTrue(verify_signed_decision(r,e,KEY,now=NOW,expected_cell="cell-a",expected_scale=1,rederive=rederive))
  self.assertFalse(verify_signed_decision(r,e,KEY,now=NOW,expected_cell="cell-b",expected_scale=1,rederive=rederive))
 def test_signature_tampering_fails(self):
  from dataclasses import replace
  e=evidence();self.assertFalse(verify_signed_decision(replace(signed(e),decision=-1),e,KEY,now=NOW,expected_cell="cell-a",expected_scale=1,rederive=rederive))
 def test_evidence_mutation_fails(self):
  from dataclasses import replace
  e=evidence();self.assertFalse(verify_signed_decision(signed(e),replace(e,payload={"resource":"changed"}),KEY,now=NOW,expected_cell="cell-a",expected_scale=1,rederive=rederive))
 def test_stale_signed_envelope_fails(self):
  e=evidence();self.assertFalse(verify_signed_decision(signed(e),e,KEY,now=NOW+100,expected_cell="cell-a",expected_scale=1,rederive=rederive))
 def test_cross_scale_replay_fails(self):
  e=evidence();self.assertFalse(verify_signed_decision(signed(e,scale=1),e,KEY,now=NOW,expected_cell="cell-a",expected_scale=2,rederive=rederive))
 def test_policy_version_is_signature_bound(self):
  from dataclasses import replace
  e=evidence();self.assertFalse(verify_signed_decision(replace(signed(e),policy_version="p2"),e,KEY,now=NOW,expected_cell="cell-a",expected_scale=1,rederive=rederive))
 def test_downgrade_unsigned_mode_is_rejected(self):
  e=evidence()
  with self.assertRaises(ValueError):sign_decision(True,"fake",e,KEY,policy_version="p1",cell_id="cell-a",scale=1,decided_at=NOW)
 def test_durable_replay_survives_store_recreation(self):
  with tempfile.TemporaryDirectory() as d:
   db=Path(d)/"replay.db";cp=Path(d)/"checkpoint.json"
   self.assertEqual(DurableReplayStore(db,cp).consume("n1",1,"a"*64,"cell-a"),Decision.ALLOW)
   self.assertEqual(DurableReplayStore(db,cp).consume("n1",2,"b"*64,"cell-a"),Decision.DENY)
 def test_sequence_gap_abstains(self):
  with tempfile.TemporaryDirectory() as d:
   self.assertEqual(DurableReplayStore(Path(d)/"r.db",Path(d)/"cp").consume("n2",2,"a"*64,"c"),Decision.ABSTAIN)
 def test_independent_checkpoint_detects_database_rollback(self):
  import sqlite3
  with tempfile.TemporaryDirectory() as d:
   db=Path(d)/"r.db";cp=Path(d)/"cp";s=DurableReplayStore(db,cp);s.consume("n1",1,"a"*64,"c")
   with sqlite3.connect(db) as con:con.execute("DELETE FROM events")
   self.assertFalse(verify_replay_state(db,cp)["valid"])
   self.assertEqual(DurableReplayStore(db,cp).consume("n2",1,"b"*64,"c"),Decision.DENY)
 def test_checkpoint_mismatch_fails_closed(self):
  with tempfile.TemporaryDirectory() as d:
   db=Path(d)/"r.db";cp=Path(d)/"cp";s=DurableReplayStore(db,cp);s.consume("n1",1,"a"*64,"c")
   cp.write_text('{"sequence":0,"head":"'+"0"*64+'"}')
   self.assertEqual(s.consume("n2",2,"b"*64,"c"),Decision.DENY)
 def test_fault_sweep_never_allows_when_source_or_target_unavailable(self):
  import itertools
  cells=[Cell("a",(0,0,0),0),Cell("b",(0,0,0),1),Cell("c",(0,0,0),1)];edges=[("a","b"),("a","c")];checked=0
  for mask in itertools.product((False,True),repeat=3):
   cs=[Cell(c.cell_id,c.point,c.scale,state="unavailable" if mask[i] else "healthy") for i,c in enumerate(cells)]
   result,_,_=GyroidTopology(cs,edges).route("a","b",lambda *_:Decision.ALLOW)
   if mask[0] or mask[1]:self.assertNotEqual(result,Decision.ALLOW)
   checked+=1
  self.assertEqual(checked,8)
 def test_pediatric_fap_uses_shared_gate_and_signed_envelope(self):
  with tempfile.TemporaryDirectory() as d:
   p=PediatricEvidence("case-1","p1",1,NOW-1,"exhausted",True,True,True,True,provenance="fixture")
   g=Gate(Path(d)/"gate.jsonl",attestor,clock=lambda:NOW);r=DurableReplayStore(Path(d)/"r.db",Path(d)/"cp")
   result=evaluate_pediatric_shared(p,NOW,g,r,KEY,"pediatric-cell",policy_attestation_verifier=lambda e:e.provenance=="fixture")
   self.assertEqual(result.decision,1);self.assertEqual(result.cell_id,"pediatric-cell")
 def test_pediatric_unknown_fap_abstains_through_shared_gate(self):
  with tempfile.TemporaryDirectory() as d:
   p=PediatricEvidence("case-2","p2",1,NOW-1,"unknown",None,True,True,True,provenance="fixture")
   g=Gate(Path(d)/"gate.jsonl",attestor,clock=lambda:NOW);r=DurableReplayStore(Path(d)/"r.db",Path(d)/"cp")
   result=evaluate_pediatric_shared(p,NOW,g,r,KEY,"pediatric-cell")
   self.assertEqual(result.decision,0)

 def test_signed_coordinator_composes_gate_route_and_durable_replay(self):
  with tempfile.TemporaryDirectory() as d:
   e=evidence();cells=[Cell("authority",(math.pi/2,0,0),0),Cell("evidence",(3*math.pi/2,0,0),1)]
   topology=GyroidTopology(cells,[("authority","evidence")])
   gate=Gate(Path(d)/"g.jsonl",attestor,clock=lambda:NOW)
   replay=DurableReplayStore(Path(d)/"r.db",Path(d)/"cp")
   result=SignedCellCoordinator(gate,replay,topology,KEY,"policy-v1").decide(e,"worker","read","authority","evidence")
   self.assertEqual(result.decision,1);self.assertEqual(result.cell_id,"evidence")
   self.assertTrue(verify_signed_decision(result,e,KEY,now=NOW,expected_cell="evidence",expected_scale=1,rederive=rederive))
 def test_signed_coordinator_abstains_when_cross_channel_gate_abstains(self):
  with tempfile.TemporaryDirectory() as d:
   e=evidence();topology=GyroidTopology([Cell("a",(math.pi/2,0,0),0),Cell("b",(3*math.pi/2,0,0),1)],[("a","b")])
   gate=Gate(Path(d)/"g.jsonl",None,clock=lambda:NOW)
   replay=DurableReplayStore(Path(d)/"r.db",Path(d)/"cp")
   result=SignedCellCoordinator(gate,replay,topology,KEY,"policy-v1").decide(e,"worker","read","a","b")
   self.assertEqual(result.decision,0)

 def test_pediatric_verified_tampering_denies_through_shared_gate(self):
  with tempfile.TemporaryDirectory() as d:
   p=PediatricEvidence("case-3","p3",1,NOW-1,"exhausted",True,True,True,True,verified_fraud_or_tampering=True,provenance="fixture")
   g=Gate(Path(d)/"g.jsonl",attestor,clock=lambda:NOW);r=DurableReplayStore(Path(d)/"r.db",Path(d)/"cp")
   result=evaluate_pediatric_shared(p,NOW,g,r,KEY,"pediatric-cell",policy_attestation_verifier=lambda e:e.provenance=="fixture")
   self.assertEqual(result.decision,-1)


 def test_cross_cell_signed_composition_requires_independent_verification(self):
  e1=evidence("n1",1);e2=evidence("n2",2)
  r1=sign_decision(1,"ok",e1,KEY,policy_version="p1",cell_id="cell-a",scale=1,decided_at=NOW)
  r2=sign_decision(1,"ok",e2,KEY,policy_version="p1",cell_id="cell-b",scale=2,decided_at=NOW)
  v1=verify_signed_decision(r1,e1,KEY,now=NOW,expected_cell="cell-a",expected_scale=1,rederive=rederive)
  v2=verify_signed_decision(r2,e2,KEY,now=NOW,expected_cell="cell-b",expected_scale=2,rederive=rederive)
  self.assertEqual(compose_verified([(r1,v1),(r2,v2)]),Decision.ALLOW)
  self.assertEqual(compose_verified([(r1,v1),(r2,False)]),Decision.ABSTAIN)
 def test_signed_effect_executor_never_calls_adapter_without_verified_allow(self):
  class Adapter:
   def __init__(self):self.calls=0
   def apply_once(self,**kwargs):self.calls+=1;return "committed"
  e=evidence();a=Adapter();executor=SignedEffectExecutor()
  abstain=sign_decision(0,"unknown",e,KEY,policy_version="p1",cell_id="cell-a",scale=1,decided_at=NOW)
  result=executor.execute(abstain,e,KEY,now=NOW,expected_cell="cell-a",expected_scale=1,rederive=lambda _e,_n:0,command_id="cmd",adapter=a,operation={"type":"fixture"})
  self.assertEqual(result[0],0);self.assertEqual(a.calls,0)
  tampered=signed(e)
  from dataclasses import replace
  tampered=replace(tampered,decision=-1)
  result=executor.execute(tampered,e,KEY,now=NOW,expected_cell="cell-a",expected_scale=1,rederive=rederive,command_id="cmd",adapter=a,operation={})
  self.assertEqual(result[0],0);self.assertEqual(a.calls,0)
 def test_signed_effect_executor_binds_allow_to_adapter_idempotency_key(self):
  class Adapter:
   def __init__(self):self.calls=[]
   def apply_once(self,**kwargs):self.calls.append(kwargs);return "committed"
  e=evidence();record=signed(e);a=Adapter()
  result=SignedEffectExecutor().execute(record,e,KEY,now=NOW,expected_cell="cell-a",expected_scale=1,
   rederive=rederive,command_id="cmd-1",adapter=a,operation={"kind":"test"})
  self.assertEqual(result[0],1);self.assertEqual(len(a.calls),1)
  self.assertEqual(a.calls[0]["decision_hash"],record.signature)

 def test_conflicting_cell_abstains(self):
  g=GyroidTopology([Cell("a",(0,0,0),0),Cell("b",(0,0,0),1,state="conflict")],[("a","b")])
  self.assertEqual(g.route("a","b",lambda *_:Decision.ALLOW)[0],Decision.ABSTAIN)
 def test_load_aware_route_prefers_lower_utilization_path(self):
  cs=[Cell("root",(0,0,0),0),Cell("hot",(0,0,0),1,load=0.9),Cell("cool",(0,0,0),1,load=0.1),Cell("target",(0,0,0),2)]
  g=GyroidTopology(cs,[("root","hot"),("root","cool"),("hot","target"),("cool","target")])
  result,path,_=g.route("root","target",lambda *_:Decision.ALLOW)
  self.assertEqual(result,Decision.ALLOW);self.assertEqual(path,("root","cool","target"))
 def test_saturated_cell_abstains_instead_of_overloading(self):
  g=GyroidTopology([Cell("a",(0,0,0),0),Cell("b",(0,0,0),1,load=1.0,capacity=1.0)],[("a","b")])
  self.assertEqual(g.route("a","b",lambda *_:Decision.ALLOW)[0],Decision.ABSTAIN)

 def test_independent_path_metric_excludes_nonverifier_intermediates(self):
  cs=[Cell("root",(0,0,0),0),Cell("ordinary",(0,0,0),1),Cell("verifier",(0,0,0),1,role="verifier"),Cell("target",(0,0,0),2)]
  g=GyroidTopology(cs,[("root","ordinary"),("ordinary","target"),("root","verifier"),("verifier","target")])
  self.assertEqual(g.independent_path_diversity("root","target"),1)

 def test_direct_route_is_not_counted_as_independent_verification_path(self):
  g=GyroidTopology([Cell("root",(0,0,0),0),Cell("target",(0,0,0),1)],[("root","target")])
  self.assertEqual(g.independent_path_diversity("root","target"),0)

if __name__=="__main__":unittest.main()
