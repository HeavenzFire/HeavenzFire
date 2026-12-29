import hashlib,json,os,tempfile,unittest
from pathlib import Path
import sys
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import vortex_verify as v

def make(seq,prev,green=True):
 r={"schema_version":"1.0","receipt_id":f"00000000-0000-4000-8000-{seq:012d}","seq":seq,"timestamp_utc":"2026-01-01T00:00:00Z","repo":"HeavenzFire/HeavenzFire","branch":"test","prev_hash":prev,"machine":{"machine_id":"a"*64,"hostname":"test","os":"Linux","arch":"x86_64","ram_mb":8192},"git":{"repo":"HeavenzFire/HeavenzFire","branch":"test","commit":"0123456789abcdef0123456789abcdef01234567","dirty":False},"checks":[{"name":n,"passed":True,"duration_ms":1,"evidence_hash":"b"*64} for n in ("git_clean_check","manifest_hash","slice_smoke","chain_self_check")],"inference_counters":[{"brain":"dots-router:qwen2.5:0.5b","calls":1,"input_tokens":1,"output_tokens":1}],"green":green}
 r["receipt_hash"]=v.digest(v.canon(r));return r

class Acceptance(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.old=v.DEFAULT.copy();v.DEFAULT["out_dir"]=self.tmp.name
  self.c={"repo":"HeavenzFire/HeavenzFire","branch":"test","out_dir":self.tmp.name}
  Path(self.tmp.name).mkdir(exist_ok=True)
 def tearDown(self):v.DEFAULT.clear();v.DEFAULT.update(self.old);self.tmp.cleanup()
 def test_at1_receipt_hash_and_green_contract(self):
  r=make(1,"GENESIS");v.write_receipt(self.c,r);self.assertTrue(v.verify_chain(self.c));self.assertTrue(r["green"])
 def test_at2_chain_continuity(self):
  a=make(1,"GENESIS");b=make(2,a["receipt_hash"]);v.write_receipt(self.c,a);v.write_receipt(self.c,b);self.assertTrue(v.verify_chain(self.c))
 def test_at3_tamper_detected(self):
  a=make(1,"GENESIS");v.write_receipt(self.c,a);p=next(Path(self.tmp.name).glob("[0-9]*.json"));p.write_text(p.read_text().replace('"hostname":"test"','"hostname":"evil"'));self.assertFalse(v.verify_chain(self.c))
 def test_at4_duplicate_hash_idempotent_local(self):
  a=make(1,"GENESIS");v.write_receipt(self.c,a);v.write_receipt(self.c,a);self.assertEqual(len([p for p in Path(self.tmp.name).glob("*.json") if p.name!="head.json"]),1)
 def test_at5_offline_outbox_flush_is_ordered(self):
  d=Path(self.tmp.name)/"outbox";d.mkdir();a=make(1,"GENESIS");b=make(2,a["receipt_hash"]);seen=[]
  (d/"0002.json").write_text(json.dumps(b));(d/"0001.json").write_text(json.dumps(a))
  def send(c,method,path,payload=None,headers=None):
   seen.append(payload["seq"]);return 201,{}
  with patch.object(v,"edge",side_effect=send):self.assertEqual(v.flush(self.c),2)
  self.assertEqual(seen,[1,2]);self.assertEqual(list(d.glob("*.json")),[])
 def test_at6_latest_opened_first(self):
  a=make(1,"GENESIS");v.write_receipt(self.c,a);self.assertTrue((Path(self.tmp.name)/"LATEST.txt").exists());self.assertTrue((Path(self.tmp.name)/"head.json").exists())
 def test_dirty_never_green(self):
  dirty={"repo":"HeavenzFire/HeavenzFire","branch":"test","commit":"0123456789abcdef0123456789abcdef01234567","dirty":True}
  with patch.object(v,"git_state",return_value=dirty),patch.object(v,"process_rss_mb",return_value=1),patch.object(v,"ollama_ping",return_value={"brain":"dots-router:qwen2.5:0.5b","calls":1,"input_tokens":1,"output_tokens":1}):
   r=v.build(self.c)
  self.assertTrue(r["git"]["dirty"]);self.assertFalse(r["green"])
 def test_future_skew_boundary(self):
  import datetime as dt
  now=dt.datetime(2026,1,1,tzinfo=dt.timezone.utc)
  at=now+dt.timedelta(seconds=300);over=now+dt.timedelta(seconds=301);past=now-dt.timedelta(days=1)
  self.assertTrue(v.timestamp_within_future_skew(at.isoformat().replace("+00:00","Z"),now))
  self.assertFalse(v.timestamp_within_future_skew(over.isoformat().replace("+00:00","Z"),now))
  self.assertTrue(v.timestamp_within_future_skew(past.isoformat().replace("+00:00","Z"),now))
 def test_fixture_matches_smoke_slice(self):
  fixture=json.loads((Path(__file__).resolve().parents[1]/"slices/fixtures/ping.json").read_text())
  spec=json.loads((Path(__file__).resolve().parents[1]/"slices/dots_smoke.json").read_text())
  self.assertEqual(fixture["model"],spec["inference"]["model"])
  self.assertEqual(fixture["messages"][0]["content"],"Reply exactly: VORTEX_PING_OK")

if __name__=="__main__":unittest.main()
