import json, tempfile, unittest
from pathlib import Path
from identity_portability.pack import append_ledger, export_pack, import_pack, verify_pack, verify_ledger

class Q12Tests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory(); self.root=Path(self.tmp.name); self.src=self.root/"src"
  for c in ("identity","memory","ledger"): (self.src/c).mkdir(parents=True)
  (self.src/"identity/profile.json").write_text('{"handle":"local-user"}')
  (self.src/"memory/notes.jsonl").write_text('{"fact":"offline"}\n')
  (self.src/"ledger/events.jsonl").write_text("")
  self.pack=self.root/"backup.hfq12"; self.password="correct horse battery staple"
 def tearDown(self): self.tmp.cleanup()
 def test_round_trip_and_ciphertext(self):
  export_pack(self.src,self.pack,self.password); self.assertNotIn(b"local-user",self.pack.read_bytes())
  self.assertTrue(verify_pack(self.pack,self.password)["valid"])
  dest=self.root/"hub"; self.assertTrue(import_pack(self.pack,dest,self.password)["imported"])
  self.assertEqual((dest/"identity/profile.json").read_text(),'{"handle":"local-user"}')
  self.assertEqual((dest/"memory/notes.jsonl").read_text(),'{"fact":"offline"}\n')
 def test_wrong_password(self):
  export_pack(self.src,self.pack,self.password)
  with self.assertRaises(Exception): verify_pack(self.pack,"not the right passphrase")
 def test_tampering(self):
  export_pack(self.src,self.pack,self.password); b=bytearray(self.pack.read_bytes()); b[-1]^=1; self.pack.write_bytes(b)
  with self.assertRaises(Exception): verify_pack(self.pack,self.password)
 def test_no_overwrite(self):
  export_pack(self.src,self.pack,self.password); d=self.root/"exists"; d.mkdir(); (d/"keep").write_text("yes")
  with self.assertRaises(FileExistsError): import_pack(self.pack,d,self.password)
  self.assertEqual((d/"keep").read_text(),"yes")
 def test_symlink_rejected(self):
  outside=self.root/"outside"; outside.write_text("secret")
  try: (self.src/"memory/link").symlink_to(outside)
  except OSError: self.skipTest("symlink unavailable")
  with self.assertRaises(ValueError): export_pack(self.src,self.pack,self.password)
 def test_short_password(self):
  with self.assertRaises(ValueError): export_pack(self.src,self.pack,"short")
 def test_ledger_tamper(self):
  p=self.src/"ledger/events.jsonl"; append_ledger(p,{"action":"export"}); append_ledger(p,{"action":"import"})
  rows=[json.loads(x) for x in p.read_text().splitlines()]; self.assertTrue(verify_ledger(rows))
  rows[0]["event"]["action"]="forged"
  with self.assertRaises(ValueError): verify_ledger(rows)
if __name__=="__main__": unittest.main()
