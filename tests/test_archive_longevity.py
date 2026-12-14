import base64,hashlib,json,unittest
from tools.archive_longevity import *

class LongevityTests(unittest.TestCase):
 def test_deterministic_build(self):
  self.assertEqual(build_archive({"z":b"z","a":b"a"},created_at="t"),build_archive({"a":b"a","z":b"z"},created_at="t"))
 def test_dual_hashes_and_manifest(self):
  d=build_archive({"x":b"payload"},created_at="t"); a=json.loads(d)
  self.assertEqual(a["hash_algorithms"],["sha256","sha512"]); self.assertEqual(verify_archive(d)["hashes_checked"],2)
 def test_empty_archive(self): self.assertEqual(verify_archive(build_archive({},created_at="t"))["records_checked"],0)
 def test_rng_replay_chunking(self):
  a=DeterministicRNG("seed").randbytes(70); r=DeterministicRNG("seed")
  self.assertEqual(a,r.randbytes(13)+r.randbytes(57))
 def test_rng_rejects_bad_inputs(self):
  with self.assertRaises(ValueError): DeterministicRNG("")
  with self.assertRaises(ValueError): DeterministicRNG("x").randbytes(-1)
 def test_payload_tamper(self):
  a=json.loads(build_archive({"x":b"old"},created_at="t")); a["records"][0]["payload_b64"]=base64.b64encode(b"new").decode()
  with self.assertRaisesRegex(ValueError,"sha256 mismatch"): verify_archive(canonical_json(a))
 def test_sha512_tamper(self):
  a=json.loads(build_archive({"x":b"x"},created_at="t")); a["records"][0]["digests"]["sha512"]="0"*128
  with self.assertRaisesRegex(ValueError,"sha512 mismatch"): verify_archive(canonical_json(a))
 def test_unknown_hash_fails_closed(self):
  a=json.loads(build_archive({},created_at="t")); a["hash_algorithms"].append("future")
  with self.assertRaisesRegex(ValueError,"algorithm declaration"): verify_archive(canonical_json(a))
 def test_duplicate_json_keys(self):
  with self.assertRaisesRegex(ValueError,"duplicate JSON key"): verify_archive(b'{"x":1,"x":2}')
 def test_noncanonical(self):
  with self.assertRaisesRegex(ValueError,"canonical JSON"): verify_archive(build_archive({},created_at="t")+b" ")
 def test_duplicate_ids(self):
  a=json.loads(build_archive({"x":b"x"},created_at="t")); a["records"].append(a["records"][0])
  with self.assertRaisesRegex(ValueError,"duplicate record_id"): verify_archive(canonical_json(a))
 def test_unknown_schema(self):
  a=json.loads(build_archive({},created_at="t")); a["schema_version"]="99"
  with self.assertRaisesRegex(ValueError,"unsupported schema"): verify_archive(canonical_json(a))
 def test_v1_migration(self):
  p=b"old"; old={"format_id":FORMAT_ID,"format_version":"1","schema_version":"1.0.0","serialization":SERIALIZATION,"payload_encoding":PAYLOAD_ENCODING,"created_at":"t","records":[{"record_id":"r","media_type":"text/plain","payload_b64":base64.b64encode(p).decode(),"sha256":hashlib.sha256(p).hexdigest()}]}
  new=migrate_document(old); self.assertEqual(verify_archive(canonical_json(new))["hashes_checked"],2)
 def test_v1_tamper_rejected(self):
  old={"format_id":FORMAT_ID,"format_version":"1","schema_version":"1.0.0","serialization":SERIALIZATION,"payload_encoding":PAYLOAD_ENCODING,"created_at":"t","records":[{"record_id":"r","media_type":"text/plain","payload_b64":base64.b64encode(b"x").decode(),"sha256":"0"*64}]}
  with self.assertRaisesRegex(ValueError,"v1.0 sha256 mismatch"): migrate_document(old)
 def test_bad_id_and_nonbytes(self):
  with self.assertRaises(ValueError): build_archive({"../x":b"x"},created_at="t")
  with self.assertRaises(TypeError): build_archive({"x":"x"},created_at="t")
 def test_timestamp_required(self):
  with self.assertRaises(ValueError): build_archive({},created_at="")
 def test_ambiguous_migration_rejected(self):
  with self.assertRaisesRegex(ValueError,"no unique migration path"): migrate_document({"schema_version":"unknown"},"target")
 def test_duplicate_migration_edge_rejected(self):
  fn=lambda d:{**d,"schema_version":"x2"}
  register_migration("x1","x2",fn)
  with self.assertRaisesRegex(ValueError,"already registered"): register_migration("x1","x2",fn)

 def test_v1_duplicate_record_id_rejected(self):
  p=b"old"; row={"record_id":"r","media_type":"text/plain","payload_b64":base64.b64encode(p).decode(),"sha256":hashlib.sha256(p).hexdigest()}
  old={"format_id":FORMAT_ID,"format_version":"1","schema_version":"1.0.0","serialization":SERIALIZATION,"payload_encoding":PAYLOAD_ENCODING,"created_at":"t","records":[row,row]}
  with self.assertRaisesRegex(ValueError,"duplicate v1.0 record_id"): migrate_document(old)

 def test_v1_unknown_top_level_fields_rejected(self):
  old={"format_id":FORMAT_ID,"format_version":"1","schema_version":"1.0.0","serialization":SERIALIZATION,"payload_encoding":PAYLOAD_ENCODING,"created_at":"t","records":[],"unreviewed_metadata":"must not be silently discarded"}
  with self.assertRaisesRegex(ValueError,"fields do not match schema"): migrate_document(old)

 def test_current_schema_noop_still_validates_archive(self):
  malformed={"schema_version":SCHEMA_VERSION,"records":[]}
  with self.assertRaisesRegex(ValueError,"fields do not match schema"): migrate_document(malformed)

 def test_migration_requires_object_input(self):
  with self.assertRaisesRegex(TypeError,"must be an object"): migrate_document([("schema_version","1.0.0")])

if __name__=="__main__": unittest.main()
