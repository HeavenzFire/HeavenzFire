import tempfile, unittest, os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from iot.nvr.core import Camera, Consent, ConsentLedger, EgressPolicy, NvrPolicy, PolicyError, RetentionManager, validate_camera_inventory, write_audit_event
NOW = datetime(2026, 12, 14, 12, tzinfo=timezone.utc)
class CameraPolicyTests(unittest.TestCase):
 def setUp(self): self.camera=Camera("front-door","zach","rtsp://192.168.1.20:554/stream"); self.policy=NvrPolicy("zach",encryption_at_rest_confirmed=True)
 def test_owner_and_consent_required(self):
  self.assertFalse(self.policy.may_record(self.camera,ConsentLedger(),"authorized-household",NOW))
  grant=Consent("front-door","authorized-household","zach",NOW-timedelta(days=1)); self.assertTrue(self.policy.may_record(self.camera,ConsentLedger([grant]),"authorized-household",NOW))
 def test_consent_must_be_owner_granted(self):
  grant=Consent("front-door","scope","intruder",NOW-timedelta(days=1))
  self.assertFalse(self.policy.may_record(self.camera,ConsentLedger([grant]),"scope",NOW))
 def test_expired_future_and_revoked_consent_denied(self):
  expired=Consent("front-door","scope","zach",NOW-timedelta(days=3),NOW-timedelta(seconds=1)); future=Consent("front-door","scope","zach",NOW+timedelta(seconds=1)); revoked=Consent("front-door","scope","zach",NOW-timedelta(days=1),recording_allowed=False)
  for grant in [expired,future,revoked]: self.assertFalse(self.policy.may_record(self.camera,ConsentLedger([grant]),"scope",NOW))
 def test_wrong_owner_and_disabled_camera_denied(self):
  self.assertFalse(self.policy.may_record(Camera("x","other",self.camera.stream_url),ConsentLedger(),"scope",NOW)); self.assertFalse(self.policy.may_record(Camera("x","zach",self.camera.stream_url,False),ConsentLedger(),"scope",NOW))
 def test_public_host_credentials_and_non_rtsp_rejected(self):
  for url in ["rtsp://8.8.8.8/live","rtsp://user:secret@192.168.1.2/live","https://192.168.1.2/live","rtsp://camera.local/live"]:
   with self.subTest(url=url), self.assertRaises(PolicyError): Camera("x","zach",url).validate()
 def test_biometric_cloud_and_unencrypted_modes_rejected(self):
  with self.assertRaises(PolicyError): NvrPolicy("zach",biometric_identification=True,encryption_at_rest_confirmed=True).validate()
  with self.assertRaises(PolicyError): NvrPolicy("zach",local_only=False,encryption_at_rest_confirmed=True).validate()
  with self.assertRaises(PolicyError): NvrPolicy("zach").validate()
 def test_inventory_rejects_foreign_or_duplicate(self):
  with self.assertRaises(PolicyError): validate_camera_inventory([self.camera,self.camera],"zach")
  with self.assertRaises(PolicyError): validate_camera_inventory([Camera("x","other",self.camera.stream_url)],"zach")
class EgressTests(unittest.TestCase):
 def test_allowlist_only_and_no_dns(self):
  p=EgressPolicy(["192.168.1.20"]); self.assertTrue(p.allows("192.168.1.20"))
  for host in ["192.168.1.21","8.8.8.8","example.com","127.0.0.1","169.254.1.1"]: self.assertFalse(p.allows(host),host)
 def test_public_ip_cannot_enter_allowlist(self):
  with self.assertRaises(PolicyError): EgressPolicy(["1.1.1.1"])
class RetentionTests(unittest.TestCase):
 def test_prunes_expired_regular_files_and_preserves_recent(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp); old=root/"old.mkv"; recent=root/"recent.mkv"; old.write_bytes(b"old"); recent.write_bytes(b"new")
   os.utime(old,(NOW.timestamp()-9*86400,)*2); os.utime(recent,(NOW.timestamp()-86400,)*2)
   self.assertEqual(RetentionManager(root,7).prune(NOW),["old.mkv"]); self.assertFalse(old.exists()); self.assertTrue(recent.exists())
 def test_symlink_not_followed(self):
  with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as outside:
   victim=Path(outside)/"keep.mkv"; victim.write_bytes(b"keep"); link=Path(tmp)/"escape.mkv"
   try: link.symlink_to(victim)
   except (OSError,NotImplementedError): self.skipTest("symlink unavailable")
   RetentionManager(tmp,1).prune(NOW); self.assertTrue(victim.exists())
 def test_timezone_and_retention_bounds(self):
  with tempfile.TemporaryDirectory() as tmp:
   with self.assertRaises(PolicyError): RetentionManager(tmp,0)
   with self.assertRaises(PolicyError): RetentionManager(tmp,7).prune(datetime(2026,1,1))
class AuditTests(unittest.TestCase):
 def test_audit_contains_only_minimal_metadata(self):
  with tempfile.TemporaryDirectory() as tmp:
   path=Path(tmp)/"audit.jsonl"; write_audit_event(path,"recording_started","cam-1",NOW); data=path.read_text()
   self.assertIn("recording_started",data); self.assertNotIn("rtsp",data); self.assertNotIn("password",data); self.assertEqual(path.stat().st_mode&0o777,0o600); self.assertTrue(data.endswith("\n"))
 def test_unknown_audit_event_rejected(self):
  with tempfile.TemporaryDirectory() as tmp, self.assertRaises(PolicyError): write_audit_event(Path(tmp)/"audit","face_detected","cam-1",NOW)
if __name__=="__main__": unittest.main()
