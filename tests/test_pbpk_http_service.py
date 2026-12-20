import json,os,tempfile,threading,time,unittest,urllib.error,urllib.request
from unittest import mock
import pbpk_http_service as service
TOKEN="pbpk-test-token-with-at-least-24-chars"
class PBPKHTTPIntegrationTests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):cls.latencies=[]
 @classmethod
 def tearDownClass(cls):
  rows=cls.latencies
  if rows:
   ordered=sorted(x[3] for x in rows); mid=len(ordered)//2
   print(f"HTTP_LATENCY count={len(rows)} p50_ms={ordered[mid]:.3f} max_ms={max(ordered):.3f}")
   for method,path,status,ms in rows:print(f"HTTP_REQUEST method={method} path={path} status={status} latency_ms={ms:.3f}")
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory(); self.path=os.path.join(self.tmp.name,"prov.jsonl")
  self.server=service.create_server("127.0.0.1",0,store_path=self.path,token=TOKEN,actor_identity="ci.integration"); self.thread=threading.Thread(target=self.server.serve_forever,daemon=True); self.thread.start()
  self.base=f"http://127.0.0.1:{self.server.server_port}"; self.headers={"Authorization":"Bearer "+TOKEN,"X-PBPK-Actor":"ci.integration"}
 def tearDown(self):self.server.shutdown(); self.server.server_close(); self.thread.join(2); self.tmp.cleanup()
 def req(self,method,path,body=None,headers=None):
  data=None if body is None else body if isinstance(body,bytes) else json.dumps(body,allow_nan=True).encode()
  h=dict(self.headers); h.update(headers or {}); q=urllib.request.Request(self.base+path,data=data,headers=h,method=method); t=time.perf_counter()
  try:
   with urllib.request.urlopen(q,timeout=5) as r:status,payload=r.status,json.loads(r.read())
  except urllib.error.HTTPError as e:status,payload=e.code,json.loads(e.read())
  ms=(time.perf_counter()-t)*1000; self.__class__.latencies.append((method,path,status,ms)); return status,payload,ms
 def test_30_health_public_loopback(self):
  s,b,_=self.req("GET","/health",headers={"Authorization":"","X-PBPK-Actor":""});self.assertEqual(s,200);self.assertEqual(b["network_scope"],"loopback-only")
 def test_31_capabilities_auth_required(self):self.assertEqual(self.req("GET","/v1/capabilities",headers={"Authorization":""})[0],401)
 def test_32_capabilities_enumerates_five_routes(self):
  s,b,_=self.req("GET","/v1/capabilities");self.assertEqual(s,200);self.assertEqual(len(b["endpoints"]),5)
 def test_33_valid_emulation_writes_provenance(self):
  with mock.patch.object(service,"current_commit",return_value="a"*40):s,b,_=self.req("POST","/v1/emulations",{"duration_h":.2,"dt_h":.1})
  self.assertEqual(s,201);self.assertEqual(b["provenance"]["actor"],"ci.integration");self.assertEqual(b["provenance"]["commit"],"a"*40);self.assertEqual(len(b["provenance"]["output_sha256"]),64);self.assertEqual(b["output"]["model_type"],"pbpk_emulation")
 def test_34_run_lookup_reads_record(self):
  with mock.patch.object(service,"current_commit",return_value="b"*40):_,created,_=self.req("POST","/v1/emulations",{"duration_h":.2,"dt_h":.1})
  s,b,_=self.req("GET","/v1/emulations/"+created["run_id"]);self.assertEqual(s,200);self.assertEqual(b["output"],created["output"])
 def test_35_hash_chain_is_valid_and_linked(self):
  with mock.patch.object(service,"current_commit",return_value="c"*40):
   self.req("POST","/v1/emulations",{"duration_h":.2,"dt_h":.1});self.req("POST","/v1/emulations",{"duration_h":.2,"dt_h":.1})
  with open(self.path) as f:rows=[json.loads(x) for x in f]
  self.assertEqual(len(rows),2);self.assertTrue(service.ProvenanceStore.verify_records(rows));self.assertEqual(rows[1]["previous_hash"],rows[0]["record_hash"])
 def test_36_missing_auth_rejected(self):self.assertEqual(self.req("POST","/v1/emulations",{},{"Authorization":""})[0],401)
 def test_37_invalid_actor_rejected(self):self.assertEqual(self.req("GET","/v1/capabilities",headers={"X-PBPK-Actor":""})[0],400)
 def test_38_malformed_json_rejected(self):self.assertEqual(self.req("POST","/v1/emulations",b"{bad")[0],400)
 def test_39_nonfinite_json_rejected(self):self.assertEqual(self.req("POST","/v1/emulations",b'{"duration_h":NaN}')[0],400)
 def test_40_boolean_number_rejected(self):self.assertEqual(self.req("POST","/v1/emulations",{"duration_h":True})[0],400)
 def test_41_bad_step_and_unknown_field_rejected(self):
  self.assertEqual(self.req("POST","/v1/emulations",{"duration_h":1,"dt_h":.3})[0],400);self.assertEqual(self.req("POST","/v1/emulations",{"unexpected":1})[0],400)
 def test_42_bad_compound_and_dose_rejected(self):
  self.assertEqual(self.req("POST","/v1/emulations",{"doses_mg":{"unknown":1}})[0],400);self.assertEqual(self.req("POST","/v1/emulations",{"doses_mg":{"caffeine":-1}})[0],400)
 def test_43_non_loopback_bind_refused(self):
  with self.assertRaises(ValueError):service.create_server("0.0.0.0",0,store_path=self.path,token=TOKEN)
 def test_44_missing_commit_fails_closed(self):
  with mock.patch.object(service,"current_commit",side_effect=RuntimeError("missing")):s,_,_=self.req("POST","/v1/emulations",{"duration_h":.2,"dt_h":.1})
  self.assertEqual(s,503)
 def test_45_tampering_detected(self):
  with mock.patch.object(service,"current_commit",return_value="d"*40):self.req("POST","/v1/emulations",{"duration_h":.2,"dt_h":.1})
  with open(self.path) as f:rows=[json.loads(x) for x in f]
  rows[0]["actor"]="changed";self.assertFalse(service.ProvenanceStore.verify_records(rows))
 def test_46_provenance_endpoint_lists_records(self):
  with mock.patch.object(service,"current_commit",return_value="e"*40):
   self.req("POST","/v1/emulations",{"duration_h":0.2,"dt_h":0.1})
  status,body,_=self.req("GET","/v1/provenance")
  self.assertEqual(status,200);self.assertEqual(body["count"],1);self.assertEqual(len(body["records"]),1)

 def test_47_actor_must_match_credential_identity(self):
  status,body,_=self.req("GET","/v1/capabilities",headers={"X-PBPK-Actor":"different.actor"})
  self.assertEqual(status,403);self.assertEqual(body["error"],"actor_identity_mismatch")

if __name__=="__main__":unittest.main(verbosity=2)
